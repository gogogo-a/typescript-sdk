import type { ProtocolError } from '../types/errors';
import type { JSONRPCErrorResponse, JSONRPCRequest } from '../types/index';
import type { Transport } from './transport';

/** Answers a request rejected before dispatch with the inspector's error. */
export function sendRawRequestRejection(
    transport: Transport | undefined,
    request: JSONRPCRequest,
    error: ProtocolError,
    onerror: (error: Error) => void
): void {
    const response: JSONRPCErrorResponse = {
        jsonrpc: '2.0',
        id: request.id,
        error: {
            code: error.code,
            message: error.message,
            ...(error.data !== undefined && { data: error.data })
        }
    };
    transport?.send(response).catch(sendError => onerror(new Error(`Failed to send an error response: ${sendError}`)));
}
