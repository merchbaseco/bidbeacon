import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { logger } from '@/utils/logger';
import { getDatabaseConfig } from './database-config';
import * as schema from './schema';

const databaseConfig = getDatabaseConfig();

const queryClient = postgres({
    host: databaseConfig.host,
    port: databaseConfig.port,
    database: databaseConfig.name,
    username: databaseConfig.user,
    password: databaseConfig.password,
    max: 5,
    idle_timeout: 10_000,
    max_lifetime: 30_000,
    onnotice: process.env.NODE_ENV === 'development' ? notice => logger.info(notice, 'Postgres notice') : undefined,
});

export const db = drizzle(queryClient, {
    schema,
    logger: process.env.NODE_ENV === 'development',
});

export type Database = typeof db;

export const testConnection = async () => {
    try {
        await db.execute('SELECT 1');
        return true;
    } catch (error) {
        logger.error({ err: error }, 'Unable to connect to database');
        throw error;
    }
};
