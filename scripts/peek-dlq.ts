#!/usr/bin/env node

import { GetQueueAttributesCommand, ReceiveMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { awsClientConfig } from '@/worker/aws-client-config';

const sqsClient = new SQSClient(awsClientConfig());

const getDlqUrlFromMainQueue = async (mainQueueUrl: string): Promise<string | null> => {
    try {
        const command = new GetQueueAttributesCommand({
            QueueUrl: mainQueueUrl,
            AttributeNames: ['RedrivePolicy'],
        });

        const response = await sqsClient.send(command);
        const redrivePolicy = response.Attributes?.RedrivePolicy;

        if (!redrivePolicy) {
            return null;
        }

        const policy = JSON.parse(redrivePolicy);
        const dlqArn = policy.deadLetterTargetArn;

        if (!dlqArn) {
            return null;
        }

        const arnParts = dlqArn.split(':');
        if (arnParts.length !== 6 || arnParts[0] !== 'arn' || arnParts[1] !== 'aws' || arnParts[2] !== 'sqs') {
            console.warn('[SQS] Invalid DLQ ARN format:', dlqArn);
            return null;
        }

        const region = arnParts[3];
        const accountId = arnParts[4];
        const queueName = arnParts[5];

        return `https://sqs.${region}.amazonaws.com/${accountId}/${queueName}`;
    } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        console.error('[SQS] Error getting DLQ URL from RedrivePolicy:', errorMessage);
        return null;
    }
};

const parseAmsPayload = (body: string | undefined): unknown => {
    if (!body) {
        throw new Error('Message body is empty');
    }

    try {
        const parsed = JSON.parse(body);

        if (parsed.Type === 'Notification' && parsed.Message) {
            return JSON.parse(parsed.Message);
        }

        return parsed;
    } catch (error) {
        throw new Error(`Failed to parse message body: ${error instanceof Error ? error.message : String(error)}`);
    }
};

const extractErrorInfo = (
    payload: unknown
): {
    datasetId: string;
    errorType: string;
    errorDetails: string;
} => {
    const datasetId = typeof payload === 'object' && payload !== null && 'dataset_id' in payload ? String(payload.dataset_id) : 'unknown';

    let errorType = 'Unknown';
    let errorDetails = '';

    if (typeof payload === 'object' && payload !== null) {
        if ('error' in payload) {
            errorType = 'Error field';
            errorDetails = JSON.stringify(payload.error);
        } else if ('errorMessage' in payload) {
            errorType = 'ErrorMessage field';
            errorDetails = String(payload.errorMessage);
        } else if ('errorCode' in payload) {
            errorType = 'ErrorCode field';
            errorDetails = String(payload.errorCode);
        }
    }

    return { datasetId, errorType, errorDetails };
};

const peekDlqMessages = async (dlqUrl: string, limit: number, filterDataset?: string): Promise<void> => {
    console.log(`\n🔍 Peeking at DLQ messages (limit: ${limit}${filterDataset ? `, dataset: ${filterDataset}` : ''})...\n`);

    const messages: Array<{
        messageId: string;
        datasetId: string;
        payload: unknown;
        receivedAt: Date;
        approximateReceiveCount?: number;
    }> = [];

    let receivedCount = 0;
    const maxAttempts = Math.ceil(limit / 10);

    for (let attempt = 0; attempt < maxAttempts && receivedCount < limit; attempt++) {
        const command = new ReceiveMessageCommand({
            QueueUrl: dlqUrl,
            MaxNumberOfMessages: Math.min(10, limit - receivedCount),
            WaitTimeSeconds: 0,
            VisibilityTimeout: 30,
            MessageSystemAttributeNames: ['ApproximateReceiveCount', 'SentTimestamp'],
        });

        const response = await sqsClient.send(command);
        const batch = response.Messages || [];

        for (const message of batch) {
            try {
                const payload = parseAmsPayload(message.Body);
                const { datasetId } = extractErrorInfo(payload);

                if (filterDataset && datasetId !== filterDataset) {
                    continue;
                }

                messages.push({
                    messageId: message.MessageId || 'unknown',
                    datasetId,
                    payload,
                    receivedAt: message.Attributes?.SentTimestamp ? new Date(Number.parseInt(message.Attributes.SentTimestamp, 10)) : new Date(),
                    approximateReceiveCount: message.Attributes?.ApproximateReceiveCount ? Number.parseInt(message.Attributes.ApproximateReceiveCount, 10) : undefined,
                });

                receivedCount++;
            } catch (error) {
                console.error(`[Error] Failed to parse message ${message.MessageId}:`, error);
            }
        }

        if (batch.length === 0) {
            break;
        }
    }

    if (messages.length === 0) {
        console.log('✅ No messages found in DLQ (or all filtered out)\n');
        return;
    }

    const byDataset = new Map<string, typeof messages>();
    for (const msg of messages) {
        const existing = byDataset.get(msg.datasetId);
        if (existing) {
            existing.push(msg);
            continue;
        }
        byDataset.set(msg.datasetId, [msg]);
    }

    console.log(`📊 Found ${messages.length} message(s) in DLQ:\n`);

    console.log('📈 Summary by dataset:');
    for (const [datasetId, msgs] of byDataset.entries()) {
        console.log(`   ${datasetId}: ${msgs.length} message(s)`);
    }
    console.log('');

    for (const [datasetId, msgs] of byDataset.entries()) {
        console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log(`📦 Dataset: ${datasetId} (${msgs.length} message(s))`);
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

        for (const msg of msgs.slice(0, 5)) {
            console.log(`Message ID: ${msg.messageId}`);
            console.log(`Received: ${msg.receivedAt.toISOString()}`);
            if (msg.approximateReceiveCount) {
                console.log(`Receive Count: ${msg.approximateReceiveCount}`);
            }

            const payload = msg.payload as Record<string, unknown>;
            const missingFields: string[] = [];
            if (!('ad_id' in payload)) {
                missingFields.push('ad_id');
            }
            if (!('ad_group_id' in payload)) {
                missingFields.push('ad_group_id');
            }
            if (!('campaign_id' in payload)) {
                missingFields.push('campaign_id');
            }
            if ('status' in payload && payload.status && typeof payload.status === 'object') {
                const status = payload.status as Record<string, unknown>;
                if (!('delivery_status' in status)) {
                    missingFields.push('status.delivery_status');
                }
            }

            if (missingFields.length > 0) {
                console.log(`⚠️  Missing fields: ${missingFields.join(', ')}`);
            }

            console.log('Payload preview:');
            console.log(JSON.stringify(msg.payload, null, 2).slice(0, 2000));
            if (JSON.stringify(msg.payload).length > 2000) {
                console.log('... (truncated)');
            }
            console.log('');
        }

        if (msgs.length > 5) {
            console.log(`... and ${msgs.length - 5} more message(s) for this dataset\n`);
        }
    }

    console.log('\n💡 Note: Messages were peeked but NOT deleted. They will become visible again after 30 seconds.\n');
};

const main = async () => {
    const args = process.argv.slice(2);
    let limit = 10;
    let filterDataset: string | undefined;

    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--limit' && args[i + 1]) {
            limit = Number.parseInt(args[i + 1], 10);
            if (Number.isNaN(limit) || limit < 1) {
                console.error('Error: --limit must be a positive number');
                process.exit(1);
            }
            i++;
        } else if (args[i] === '--dataset' && args[i + 1]) {
            filterDataset = args[i + 1];
            i++;
        } else if (args[i] === '--help' || args[i] === '-h') {
            console.log(`
Usage: tsx scripts/peek-dlq.ts [options]
   or: bun run peek-dlq [options]

The script automatically loads .env file from the project root.

Options:
  --limit N        Number of messages to peek at (default: 10)
  --dataset ID     Filter by dataset_id (optional)
  --help, -h       Show this help message

Environment variables (in .env file):
  BIDBEACON_AMS_QUEUE_URL - Main queue URL or ARN (required)
  BIDBEACON_AWS_REGION - AWS region (default: us-east-1)
  BIDBEACON_AWS_ACCESS_KEY_ID, BIDBEACON_AWS_SECRET_ACCESS_KEY - AWS credentials (or use ~/.aws/credentials)

Examples:
  bun run peek-dlq
  bun run peek-dlq --limit 20
  bun run peek-dlq --dataset ads-campaign-management-campaigns
            `);
            process.exit(0);
        }
    }

    let mainQueueUrl = process.env.BIDBEACON_AMS_QUEUE_URL;

    if (!mainQueueUrl) {
        console.error('Error: BIDBEACON_AMS_QUEUE_URL environment variable is required');
        console.error('Please set it in .env file or as an environment variable');
        process.exit(1);
    }

    if (mainQueueUrl.startsWith('arn:aws:sqs:')) {
        const arnParts = mainQueueUrl.split(':');
        if (arnParts.length === 6 && arnParts[0] === 'arn' && arnParts[1] === 'aws' && arnParts[2] === 'sqs') {
            const region = arnParts[3];
            const accountId = arnParts[4];
            const queueName = arnParts[5];
            mainQueueUrl = `https://sqs.${region}.amazonaws.com/${accountId}/${queueName}`;
            console.log(`📝 Converted ARN to URL: ${mainQueueUrl}\n`);
        }
    }

    try {
        console.log('🔗 Getting DLQ URL from main queue RedrivePolicy...');
        const dlqUrl = await getDlqUrlFromMainQueue(mainQueueUrl);

        if (!dlqUrl) {
            console.error('Error: No DLQ configured for the main queue');
            process.exit(1);
        }

        console.log(`✅ Found DLQ: ${dlqUrl}\n`);

        await peekDlqMessages(dlqUrl, limit, filterDataset);
    } catch (error) {
        console.error('Error:', error instanceof Error ? error.message : String(error));
        if (error instanceof Error && error.stack) {
            console.error(error.stack);
        }
        process.exit(1);
    }
};

main();
