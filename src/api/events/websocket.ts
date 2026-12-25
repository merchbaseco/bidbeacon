import { ServiceAccessError } from '@merchbaseco/access';
import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import type { BidBeaconAccess } from '@/services/access/bidbeacon-access';
import { registerWebSocketConnection } from '@/utils/events';
import { logger } from '@/utils/logger';
import { type BidBeaconRealtimeTicketStore, REALTIME_PROTOCOL, REALTIME_ROUTE } from './realtime';

export const registerWebSocketRoute = (fastify: FastifyInstance, options: { access: BidBeaconAccess; ticketStore: BidBeaconRealtimeTicketStore }) => {
    fastify.get(REALTIME_ROUTE, { websocket: true }, async (socket: WebSocket, request) => {
        socket.on('error', error => {
            logger.error({ err: error }, 'WebSocket connection error');
        });

        if (socket.readyState !== 1) {
            return;
        }

        const ticket = getTicketFromProtocols(request.headers['sec-websocket-protocol']);
        if (!ticket) {
            socket.close(4001, 'Realtime ticket required');
            return;
        }

        const binding = options.ticketStore.consume(ticket, {
            route: REALTIME_ROUTE,
            service: 'bidbeacon',
        });
        if (!binding) {
            socket.close(4003, 'Realtime ticket invalid or expired');
            return;
        }

        try {
            const resolved = await options.access.authorizeRequest(request);
            if (resolved.credentialKind !== 'session' || resolved.merchbaseUserId !== binding.merchbaseUserId) {
                throw new ServiceAccessError('unauthenticated');
            }
            registerWebSocketConnection(socket, resolved.principal.legacyAdsAccountIds, resolved.merchbaseUserId);
            const current = await options.access.authorizeRequest(request);
            if (current.merchbaseUserId !== resolved.merchbaseUserId) {
                throw new ServiceAccessError('unauthenticated');
            }
            const expiry = setTimeout(() => socket.close(4003, 'Session expired'), Math.max(0, Math.min(resolved.expiresAt - Date.now(), 2_147_483_647)));
            expiry.unref();
            socket.once('close', () => clearTimeout(expiry));
        } catch (error) {
            if (!(error instanceof ServiceAccessError)) {
                logger.error({ err: error }, 'WebSocket authorization failed');
            }
            socket.close(4003, 'Authentication failed');
            return;
        }

        socket.on('message', (message: Buffer | ArrayBuffer | Buffer[]) => {
            try {
                const data = JSON.parse(message.toString());
                if (data.type === 'ping') {
                    socket.send(JSON.stringify({ type: 'pong' }));
                }
            } catch (error) {
                logger.warn({ err: error }, 'Ignored a WebSocket message that could not be handled');
            }
        });
    });
};

const getTicketFromProtocols = (header: string | string[] | undefined) => {
    const values = Array.isArray(header) ? header : header?.split(',');
    if (!values?.some(value => value.trim() === REALTIME_PROTOCOL)) {
        return null;
    }
    return values?.map(value => value.trim()).find(value => value.length > 0 && value !== REALTIME_PROTOCOL);
};
