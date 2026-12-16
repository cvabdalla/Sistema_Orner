import { getAllConnectorStatuses } from '../../server/monitoramento/connectors.ts';
import type {
  VercelRequestLike,
  VercelResponseLike,
} from '../../server/monitoramento/validation.ts';

export default function handler(
  req: VercelRequestLike,
  res: VercelResponseLike,
): void {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ ok: false, error: 'Método não permitido.' });
    return;
  }

  const connectors = getAllConnectorStatuses();
  const configuredCount = connectors.filter((c) => c.configured).length;
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    configuredCount,
    totalCount: connectors.length,
    connectors,
  });
}
