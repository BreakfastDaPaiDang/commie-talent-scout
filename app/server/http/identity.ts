import { votingOverview, votingRecords, hasVotingRights } from '../voting.ts';
import { knowledgeIdentity, knowledgeMembers } from '../knowledge-identity.ts';
import type { Hono } from 'hono';
import { authenticate, logout, changePassword, login, sessionCookie } from '../auth.ts';
import { publicMember, type Env } from '../types.ts';
import {
  issueVerificationCredential,
  verificationSession,
  revokeVerificationCredential,
} from '../service-verification.ts';

export function registerIdentityRoutes(app: Hono<{ Bindings: Env }>) {
  app.post('/api/auth/login', async (c) => {
    const { secret, member } = await login(c.req.raw, c.env, await c.req.json());
    c.header('Set-Cookie', sessionCookie(secret, c.req.raw));
    return c.json({ member: publicMember(member) });
  });
  app.get('/api/auth/me', async (c) => c.json({ member: publicMember(await authenticate(c.req.raw, c.env, true)) }));
  app.post('/api/auth/verification-session', async (c) => {
    const result = await verificationSession(c.env, await authenticate(c.req.raw, c.env), await c.req.json());
    c.header(
      'Set-Cookie',
      sessionCookie(
        result.secret,
        c.req.raw,
        false,
        Math.max(0, Math.floor((Date.parse(result.expires_at) - Date.now()) / 1000)),
      ),
    );
    return c.json({ member: publicMember(result.member), expires_at: result.expires_at });
  });
  app.post('/api/admin/service-connections/create', async (c) =>
    c.json(await issueVerificationCredential(c.env, await authenticate(c.req.raw, c.env), await c.req.json())),
  );
  app.post('/api/admin/service-connections/revoke', async (c) =>
    c.json(await revokeVerificationCredential(c.env, await authenticate(c.req.raw, c.env), await c.req.json())),
  );
  app.post('/api/auth/password', async (c) => {
    const actor = await authenticate(c.req.raw, c.env, true);
    const result = await changePassword(c.env, actor, await c.req.json());
    c.header('Set-Cookie', sessionCookie('', c.req.raw, true));
    return c.json(result);
  });
  app.post('/api/auth/logout', async (c) => {
    await logout(c.req.raw, c.env);
    c.header('Set-Cookie', sessionCookie('', c.req.raw, true));
    return c.json({ ok: true });
  });
  app.get('/api/workspace', async (c) => {
    const actor = await authenticate(c.req.raw, c.env);
    return c.json({ member: publicMember(actor) });
  });
  app.get('/api/knowledge/identity', async (c) => c.json(await knowledgeIdentity(c.req.raw, c.env)));
  app.get('/api/voting/me', async (c) => c.json(await votingOverview(c.env, await authenticate(c.req.raw, c.env))));
  app.get('/api/voting/eligibility', async (c) => {
    return c.json({ held: await hasVotingRights(c.env, await authenticate(c.req.raw, c.env)) });
  });
  app.get('/api/admin/voting', async (c) =>
    c.json((await votingRecords(c.env, await authenticate(c.req.raw, c.env), true)).records),
  );
  app.get('/api/knowledge/members', async (c) => c.json(await knowledgeMembers(c.req.raw, c.env)));
}
