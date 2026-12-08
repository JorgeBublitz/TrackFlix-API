import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { api, createUser, prisma, resetDatabase } from './helpers';

beforeEach(resetDatabase);
afterAll(() => prisma.$disconnect());

describe('Registro', () => {
  it('cria um usuário e não guarda a senha em texto plano', async () => {
    await api()
      .post('/api/auth/v2/register')
      .send({ name: 'Jorge', email: 'jorge@teste.com', password: 'Senha@123' })
      .expect(201);

    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'jorge@teste.com' } });
    expect(user.password).not.toBe('Senha@123');
  });

  it('rejeita senha fraca com erro de validação', async () => {
    const res = await api()
      .post('/api/auth/v2/register')
      .send({ name: 'Jorge', email: 'jorge@teste.com', password: '123' })
      .expect(400);

    expect(res.body.errors[0].field).toBe('password');
  });

  it('retorna 409 para email já cadastrado', async () => {
    const user = await createUser();
    await api()
      .post('/api/auth/v2/register')
      .send({ name: 'Outro', email: user.email, password: 'Senha@123' })
      .expect(409);
  });

  it('retorna 400 para JSON malformado', async () => {
    await api()
      .post('/api/auth/v2/register')
      .set('Content-Type', 'application/json')
      .send('{"name": ')
      .expect(400);
  });
});

describe('Login e sessão', () => {
  it('usa a mesma mensagem para email inexistente e senha errada', async () => {
    const user = await createUser();

    const wrongEmail = await api()
      .post('/api/auth/v2/login')
      .send({ email: 'naoexiste@teste.com', password: 'Senha@123' })
      .expect(401);
    const wrongPassword = await api()
      .post('/api/auth/v2/login')
      .send({ email: user.email, password: 'Errada@123' })
      .expect(401);

    expect(wrongEmail.body.message).toBe(wrongPassword.body.message);
  });

  it('protege rotas sem token ou com token inválido', async () => {
    await api().get('/api/auth/v2/me').expect(401);
    await api().get('/api/auth/v2/me').set('Authorization', 'Bearer invalido').expect(401);
    await api().get('/api/auth/v2/me').set('Authorization', 'Token abc').expect(401);
  });

  it('retorna os dados do usuário autenticado', async () => {
    const user = await createUser();
    const res = await api().get('/api/auth/v2/me').set(user.auth).expect(200);
    expect(res.body.data).toEqual({ userId: user.id, email: user.email });
  });

  it('rotaciona o refresh token e invalida o antigo', async () => {
    const user = await createUser();

    const res = await api()
      .post('/api/auth/v2/refresh')
      .send({ refreshToken: user.refreshToken })
      .expect(200);
    expect(res.body.data.refreshToken).toBeDefined();

    await api().post('/api/auth/v2/refresh').send({ refreshToken: user.refreshToken }).expect(401);
  });

  it('aceita o refresh token pelo header x-refresh-token', async () => {
    const user = await createUser();
    await api().post('/api/auth/v2/refresh').set('x-refresh-token', user.refreshToken).expect(200);
  });

  it('retorna 401 (e não 500) para refresh token malformado', async () => {
    await api().post('/api/auth/v2/refresh').send({ refreshToken: 'nao-e-um-jwt' }).expect(401);
  });

  it('logout invalida o refresh token', async () => {
    const user = await createUser();
    await api()
      .post('/api/auth/v2/logout')
      .set(user.auth)
      .send({ refreshToken: user.refreshToken })
      .expect(200);

    await api().post('/api/auth/v2/refresh').send({ refreshToken: user.refreshToken }).expect(401);
  });
});

describe('Usuários', () => {
  it('exige autenticação para listar/buscar usuários', async () => {
    await api().get('/api/auth/v2/users').expect(401);
    await api().get('/api/auth/v2/getByName?name=maria').expect(401);
  });

  it('lista e busca usuários sem expor senha ou email', async () => {
    await createUser('Maria Silva');
    const requester = await createUser('João Souza');

    const all = await api().get('/api/auth/v2/users').set(requester.auth).expect(200);
    expect(all.body.data).toHaveLength(2);
    expect(all.body.data[0]).not.toHaveProperty('password');
    expect(all.body.data[0]).not.toHaveProperty('email');

    const found = await api()
      .get('/api/auth/v2/getByName?name=maria')
      .set(requester.auth)
      .expect(200);
    expect(found.body.data).toHaveLength(1);
    expect(found.body.data[0].name).toBe('Maria Silva');
    expect(found.body.data[0]).not.toHaveProperty('email');

    await api().get('/api/auth/v2/getByName').set(requester.auth).expect(400);
  });

  it('atualiza o próprio perfil', async () => {
    const user = await createUser();
    await api()
      .put(`/api/auth/v2/users/${user.id}`)
      .set(user.auth)
      .send({ bio: 'Fã de ficção científica' })
      .expect(200);

    const updated = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(updated.bio).toBe('Fã de ficção científica');
  });

  it('impede alterar ou remover outro usuário', async () => {
    const user = await createUser();
    const other = await createUser();

    await api().put(`/api/auth/v2/users/${other.id}`).set(user.auth).send({ name: 'Hacker' }).expect(403);
    await api().delete(`/api/auth/v2/users/${other.id}`).set(user.auth).expect(403);
  });

  it('remove o próprio usuário sem precisar de body', async () => {
    const user = await createUser();
    await api().delete(`/api/auth/v2/users/${user.id}`).set(user.auth).expect(200);
    expect(await prisma.user.findUnique({ where: { id: user.id } })).toBeNull();
  });

  it('valida o formato do id na URL', async () => {
    const user = await createUser();
    await api().delete('/api/auth/v2/users/nao-e-uuid').set(user.auth).expect(400);
  });
});

describe('Segurança e concorrência de Refresh Tokens', () => {
  it('armazena apenas o hash SHA-256 do refresh token no PostgreSQL (nunca texto puro)', async () => {
    const user = await createUser();
    const rows = await prisma.refreshToken.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].token).not.toBe(user.refreshToken);
    expect(rows[0].token).toMatch(/^[a-f0-9]{64}$/);
  });

  it('detecta reutilização de refresh token já rotacionado e revoga todas as sessões do usuário', async () => {
    const user = await createUser();

    // Rotação legítima: T1 -> T2
    const rotated = await api()
      .post('/api/auth/v2/refresh')
      .send({ refreshToken: user.refreshToken })
      .expect(200);
    const secondRefreshToken = rotated.body.data.refreshToken as string;
    expect(secondRefreshToken).toBeDefined();

    // Replay malicioso de T1: deve retornar 401 E revogar T2 (família inteira)
    await api()
      .post('/api/auth/v2/refresh')
      .send({ refreshToken: user.refreshToken })
      .expect(401);

    await api()
      .post('/api/auth/v2/refresh')
      .send({ refreshToken: secondRefreshToken })
      .expect(401);

    const remaining = await prisma.refreshToken.count({ where: { userId: user.id } });
    expect(remaining).toBe(0);
  });

  it('trata rotação concorrente de refresh token atomicamente (no máximo 1 vence sob 5 chamadas simultâneas)', async () => {
    const user = await createUser();

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        api().post('/api/auth/v2/refresh').send({ refreshToken: user.refreshToken }),
      ),
    );

    const ok = results.filter((r) => r.status === 200);
    const rejected = results.filter((r) => r.status === 401);

    expect(ok.length).toBe(1);
    expect(rejected.length).toBe(4);
  });

  it('rejeita refresh token expirado no banco com 401 e revoga a sessão', async () => {
    const user = await createUser();
    await prisma.refreshToken.updateMany({
      where: { userId: user.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    await api()
      .post('/api/auth/v2/refresh')
      .send({ refreshToken: user.refreshToken })
      .expect(401);

    const remaining = await prisma.refreshToken.count({ where: { userId: user.id } });
    expect(remaining).toBe(0);
  });
});
