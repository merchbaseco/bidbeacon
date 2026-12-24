import net from 'node:net';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '0.0.0.0']);
const connect = net.Socket.prototype.connect;

const readTarget = (args: unknown[]): { host: string; isPath: boolean } => {
    const first = Array.isArray(args[0]) ? args[0][0] : args[0];
    if (typeof first === 'object' && first !== null) {
        const options = first as { host?: string; path?: string | null };
        return { host: options.host ?? 'localhost', isPath: Boolean(options.path) };
    }
    if (typeof first === 'string' && Number.isNaN(Number(first))) {
        return { host: first, isPath: true };
    }
    return { host: typeof args[1] === 'string' ? args[1] : 'localhost', isPath: false };
};

net.Socket.prototype.connect = function refuseOutsideHosts(this: net.Socket, ...args: unknown[]) {
    const { host, isPath } = readTarget(args);
    if (!(isPath || LOOPBACK_HOSTS.has(host))) {
        throw new Error(`Tests may not reach the network: refused a connection to ${host}.`);
    }
    return Reflect.apply(connect, this, args) as net.Socket;
} as typeof connect;
