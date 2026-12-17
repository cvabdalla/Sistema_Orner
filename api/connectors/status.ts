import { getAllConnectorStatuses } from '../../server/monitoramento/connectors.ts';
import type {
  VercelRequestLike,
  VercelResponseLike,
} from '../../server/monitoramento/validation.ts';

export default async function handler(
  req: VercelRequestLike,
  res: VercelResponseLike,
): Promise<void> {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ ok: false, error: 'Método não permitido.' });
    return;
  }

  try {
    const connectors = await getAllConnectorStatuses();
    const configuredCount = connectors.filter((c) => c.configured).length;
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      ok: true,
      configuredCount,
      totalCount: connectors.length,
      connectors,
    });
  } catch (err) {
    console.error('[api/connectors/status]', err);
    res.status(500).json({
      ok: false,
      error: 'Erro interno ao consultar status das integrações.',
    });
  }
}
