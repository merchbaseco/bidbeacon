import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { logger } from '@/utils/logger';
import { getDatabaseConfig } from './database-config';

export const runMigrations = async () => {
    logger.info('Starting database migrations');

    try {
        const databaseConfig = getDatabaseConfig();

        const migrationClient = postgres({
            host: databaseConfig.host,
            port: databaseConfig.port,
            database: databaseConfig.name,
            username: databaseConfig.user,
            password: databaseConfig.password,
            max: 1,
            onnotice: process.env.NODE_ENV === 'development' ? notice => logger.info(notice, 'Postgres notice') : undefined,
        });

        const migrationDb = drizzle(migrationClient);

        await migrate(migrationDb, {
            migrationsFolder: './drizzle',
            migrationsTable: '__drizzle_migrations',
        });

        logger.info('All migrations completed successfully');

        await migrationClient.end();
    } catch (error) {
        logger.error({ err: error }, 'Database migration failed');
        throw error;
    }
};
