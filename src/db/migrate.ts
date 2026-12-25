import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { logger } from '@/utils/logger';
import { getDatabaseConfig } from './database-config';

export const runMigrations = async () => {
    logger.info('Starting database migrations');

    try {
        const databaseConfig = getDatabaseConfig();

        // Create a dedicated connection for migrations
        const migrationClient = postgres({
            host: databaseConfig.host,
            port: databaseConfig.port,
            database: databaseConfig.name,
            username: databaseConfig.user,
            password: databaseConfig.password,
            max: 1, // Single connection for migrations
            onnotice: process.env.NODE_ENV === 'development' ? notice => logger.info(notice, 'Postgres notice') : undefined,
        });

        const migrationDb = drizzle(migrationClient);

        // Run migrations from the drizzle folder
        await migrate(migrationDb, {
            migrationsFolder: './drizzle',
            migrationsTable: '__drizzle_migrations',
        });

        logger.info('All migrations completed successfully');

        // Close the migration connection
        await migrationClient.end();
    } catch (error) {
        logger.error({ err: error }, 'Database migration failed');
        throw error;
    }
};

// Helpers live in src/db/database-config.ts
