import { extractUtilityBillFromFile } from '../../server/monitoramento/billExtractor.ts';
import {
  checkConnectorRateLimit,
  getClientIpFromHeaders,
  parseJsonBody,
} from '../../server/monitoramento/validation.ts';
import type {
  VercelRequestLike,
  VercelResponseLike,
} from '../../server/monitoramento/validation.ts';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '20mb',
    },
  },
};

export default async function handler(
  req: VercelRequestLike,
  res: VercelResponseLike,
): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ ok: false, error: 'Método não permitido.' });
    return;
  }

  if (!checkConnectorRateLimit(getClientIpFromHeaders(req))) {
    res.status(429).json({
      ok: false,
      error:
        'Limite de requisições de leitura atingido. Aguarde 1 minuto antes de tentar novamente.',
    });
    return;
  }

  try {
    const body = parseJsonBody(req.body);
    const result = await extractUtilityBillFromFile({
      fileName: typeof body.fileName === 'string' ? body.fileName : undefined,
      mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
      base64Data:
        typeof body.base64Data === 'string' ? body.base64Data : undefined,
    });

    res.setHeader('Cache-Control', 'no-store');
    res.status(result.statusCode).json(
      result.ok
        ? { ok: true, bill: result.bill }
        : { ok: false, error: result.error },
    );
  } catch (err) {
    console.error('[vercel/monitoramento/extract-bill]', err);
    res.status(500).json({
      ok: false,
      error: 'Erro interno ao processar a conta de energia.',
    });
  }
}
