import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/** Public responses contain statuses only: no hosts, URLs, credentials, versions or error texts. */
export function createHealthController({ config, healthService }) {
  const info = { service: config.appName, status: 'ok' };
  return {
    root: (req, res) => ApiResponse.ok(res, { ...info, apiVersion: 'v1' }, 'Service information'),
    live: (req, res) =>
      ApiResponse.ok(
        res,
        { status: 'alive', uptimeSeconds: Math.round(process.uptime()) },
        'Service is alive',
      ),
    ready: asyncHandler(async (req, res) => {
      const { ready, dependencies } = await healthService.readiness();
      const body = { status: ready ? 'ready' : 'not_ready', dependencies };
      if (ready) return ApiResponse.ok(res, body, 'Service is ready');
      return res.status(503).json({
        success: false,
        message: 'Service is not ready',
        error: { code: 'DEPENDENCY_UNAVAILABLE', details: body },
        requestId: req.id,
      });
    }),
    api: (req, res) => ApiResponse.ok(res, { ...info, apiVersion: 'v1' }, 'API is healthy'),
  };
}
