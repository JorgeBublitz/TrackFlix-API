import { createHash } from 'crypto';
import prisma from '../config/prisma';

import { HashUtil } from '../utils/hash.util';
import { JwtUtil } from '../utils/jwt.util';
import { AppError } from '../utils/app-error';
import { TokenPair } from '../types/jwt.types';
import { RegisterInput, LoginInput } from '../utils/zod/validation.schemas';

function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export class AuthService {
  // 🟩 CREATE — Registrar novo usuário
  static async register(data: RegisterInput): Promise<void> {
    const existingUser = await prisma.user.findUnique({
      where: { email: data.email },
    });

    if (existingUser) throw new AppError('Email já está em uso', 409);

    const hashedPassword = await HashUtil.hashPassword(data.password);

    await prisma.user.create({
      data: {
        name: data.name,
        email: data.email,
        password: hashedPassword,
      },
    });
  }

  // 🟨 READ — Buscar todos os usuários (dados públicos, sem senha/email)
  static async getAll() {
    return prisma.user.findMany({
      select: {
        id: true,
        name: true,
        bio: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // 🟨 READ — Buscar usuários por nome (dados públicos, sem senha/email)
  static async getByName(name: string) {
    return prisma.user.findMany({
      where: {
        name: {
          contains: name,
          mode: 'insensitive',
        },
      },
      select: {
        id: true,
        name: true,
        bio: true,
        createdAt: true,
      },
    });
  }

  // 🟦 UPDATE — Atualizar dados de um usuário
  static async update(
    userId: string,
    data: { name?: string; email?: string; password?: string; bio?: string }
  ): Promise<void> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('Usuário não encontrado', 404);

    if (data.email && data.email !== user.email) {
      const emailTaken = await prisma.user.findUnique({ where: { email: data.email } });
      if (emailTaken) throw new AppError('Email já está em uso', 409);
    }

    const updateData: { name?: string; email?: string; password?: string; bio?: string } = {};

    if (data.name !== undefined) updateData.name = data.name;
    if (data.email !== undefined) updateData.email = data.email;
    if (data.bio !== undefined) updateData.bio = data.bio;
    if (data.password !== undefined) {
      updateData.password = await HashUtil.hashPassword(data.password);
    }

    await prisma.user.update({
      where: { id: userId },
      data: updateData,
    });
  }

  // 🟥 DELETE — Remover usuário
  static async delete(userId: string): Promise<void> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('Usuário não encontrado', 404);

    await prisma.user.delete({
      where: { id: userId },
    });
  }

  // 🔑 LOGIN — Autenticação e geração de tokens
  static async login(data: LoginInput): Promise<TokenPair> {
    // Mensagem única para email e senha: não revela quais emails estão cadastrados
    const user = await prisma.user.findUnique({ where: { email: data.email } });
    if (!user) throw new AppError('Email ou senha inválidos', 401);

    const isPasswordValid = await HashUtil.comparePassword(data.password, user.password);
    if (!isPasswordValid) throw new AppError('Email ou senha inválidos', 401);

    const payload = { userId: user.id, email: user.email };

    const accessToken = JwtUtil.generateAccessToken(payload);
    const refreshToken = JwtUtil.generateRefreshToken(payload);
    const tokenHash = hashRefreshToken(refreshToken);

    // Rotação transacional: remove tokens anteriores e armazena apenas o hash SHA-256
    await prisma.$transaction([
      prisma.refreshToken.deleteMany({ where: { userId: user.id } }),
      prisma.refreshToken.create({
        data: {
          token: tokenHash,
          userId: user.id,
          expiresAt: JwtUtil.getRefreshTokenExpirationDate(),
        },
      }),
    ]);

    return { accessToken, refreshToken };
  }

  // ♻️ REFRESH — Rotação atômica contra concorrência + hash SHA-256 + detecção de reuso
  static async refreshAccessToken(refreshToken: string): Promise<TokenPair> {
    let payload;
    try {
      payload = JwtUtil.verifyRefreshToken(refreshToken);
    } catch {
      throw new AppError('Refresh token inválido', 401);
    }

    const tokenHash = hashRefreshToken(refreshToken);
    const newAccessToken = JwtUtil.generateAccessToken({
      userId: payload.userId,
      email: payload.email,
    });
    const newRefreshToken = JwtUtil.generateRefreshToken({
      userId: payload.userId,
      email: payload.email,
    });
    const newTokenHash = hashRefreshToken(newRefreshToken);
    const newExpiresAt = JwtUtil.getRefreshTokenExpirationDate();

    // Transação interativa com deleteMany condicional:
    // Em requisições concorrentes com o mesmo token, APENAS UMA obtém count === 1.
    // Qualquer corrida/reuso cai em count === 0 e revoga todas as sessões do usuário.
    const rotated = await prisma.$transaction(async (tx) => {
      const consumed = await tx.refreshToken.deleteMany({
        where: {
          token: tokenHash,
          expiresAt: { gt: new Date() },
        },
      });

      if (consumed.count === 0) {
        await tx.refreshToken.deleteMany({ where: { userId: payload.userId } });
        return false;
      }

      await tx.refreshToken.create({
        data: {
          token: newTokenHash,
          userId: payload.userId,
          expiresAt: newExpiresAt,
        },
      });
      return true;
    });

    if (!rotated) {
      throw new AppError('Refresh token inválido ou expirado', 401);
    }

    return { accessToken: newAccessToken, refreshToken: newRefreshToken };
  }

  // 🚪 LOGOUT — Invalidar refresh token (por hash SHA-256)
  static async logout(refreshToken: string): Promise<void> {
    await prisma.refreshToken.deleteMany({
      where: { token: hashRefreshToken(refreshToken) },
    });
  }
}
