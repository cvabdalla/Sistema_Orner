import {
  clearBrandCaches,
  syncBrandFromServer,
} from '../../server/monitoramento/connectors.ts';
import {
  deletePortalCredential,
  isDirectLoginBrand,
  savePortalCredential,
  verifyPortalCredentialCaller,
} from '../../server/monitoramento/credentialStore.ts';
import {
  checkConnectorRateLimit,
  getClientIpFromHeaders,
  getFirstQueryValue,
  parseJsonBody,
} from '../../server/monitoramento/validation.ts';
import type {
  VercelRequestLike,
  VercelResponseLike,
} from '../../server/monitoramento/validation.ts';

export default async function handler(
  req: VercelRequestLike,
  res: VercelResponseLike,
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST' && req.method !== 'DELETE') {
    res.setHeader('Allow', 'POST, DELETE');
    res.status(405).json({ ok: false, error: 'Método não permitido.' });
    return;
  }

  if (!checkConnectorRateLimit(getClientIpFromHeaders(req))) {
    res.status(429).json({
      ok: false,
      error:
        'Limite de requisições atingido. Aguarde 1 minuto antes de tentar novamente.',
    });
    return;
  }

  const caller = await verifyPortalCredentialCaller(req.headers);
  if (!caller.ok) {
    res.status(caller.status).json({ ok: false, error: caller.error });
    return;
  }

  try {
    if (req.method === 'DELETE') {
      const brandParam = getFirstQueryValue(req.query?.brand);
      if (!isDirectLoginBrand(brandParam)) {
        res.status(400).json({
          ok: false,
          error: 'Integração inválida para remoção de credencial.',
        });
        return;
      }

      await deletePortalCredential(brandParam);
      clearBrandCaches(brandParam);
      res.status(200).json({
        ok: true,
        brand: brandParam,
        message: 'Credencial removida do cofre com sucesso.',
      });
      return;
    }

    const body = parseJsonBody(req.body);
    if (!isDirectLoginBrand(body.brand)) {
      res.status(400).json({
        ok: false,
        error:
          'Esta integração utiliza chave de servidor e não aceita login direto por usuário e senha.',
      });
      return;
    }

    const username =
      typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    const saved = await savePortalCredential(body.brand, {
      username,
      password,
      updatedBy: caller.email,
    });

    if (!saved.ok) {
      res.status(400).json({ ok: false, error: saved.error });
      return;
    }

    clearBrandCaches(body.brand);
    const syncResult = await syncBrandFromServer(body.brand, { force: true });

    res.status(200).json({
      ok: syncResult.ok,
      saved: true,
      persisted: saved.persisted,
      brand: body.brand,
      username: saved.username,
      updatedAt: saved.updatedAt,
      plantCount: syncResult.plants.length,
      syncedAt: syncResult.syncedAt,
      message: syncResult.message,
    });
  } catch (err) {
    console.error('[api/connectors/credentials]', err);
    res.status(500).json({
      ok: false,
      error: 'Erro interno ao gerenciar credencial do portal.',
    });
  }
}
