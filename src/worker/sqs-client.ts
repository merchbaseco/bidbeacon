import { CloudWatchClient, GetMetricStatisticsCommand } from '@aws-sdk/client-cloudwatch';
import type { Message } from '@aws-sdk/client-sqs';
import { DeleteMessageCommand, GetQueueAttributesCommand, ReceiveMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { createContextLogger } from '@/utils/logger';
import { awsClientConfig } from './aws-client-config';

const logger = createContextLogger({ component: 'sqs' });

const sqsClient = new SQSClient(awsClientConfig());

const cloudWatchClient = new CloudWatchClient(awsClientConfig());

const queueUrl = process.env.BIDBEACON_AMS_QUEUE_URL;
if (!queueUrl) {
    throw new Error('BIDBEACON_AMS_QUEUE_URL environment variable is required');
}

export const testAwsConnection = async (): Promise<void> => {
    try {
        const command = new GetQueueAttributesCommand({
            QueueUrl: queueUrl,
            AttributeNames: ['QueueArn'],
        });
        await sqsClient.send(command);
    } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        if (errorMessage.includes('Credentials') || errorMessage.includes('credentials')) {
            throw new Error(
                `AWS credentials not found. Provide credentials via IAM role, BIDBEACON_AWS_ACCESS_KEY_ID/BIDBEACON_AWS_SECRET_ACCESS_KEY env vars, or ~/.aws/credentials file. Error: ${errorMessage}`
            );
        }
        throw error;
    }
};

export const receiveMessages = async (waitTimeSeconds = 10): Promise<Message[]> => {
    const command = new ReceiveMessageCommand({
        QueueUrl: queueUrl,
        WaitTimeSeconds: waitTimeSeconds,
        MaxNumberOfMessages: 10,
        VisibilityTimeout: 30,
    });

    const response = await sqsClient.send(command);
    return response.Messages || [];
};

export const deleteMessage = async (receiptHandle: string): Promise<void> => {
    const command = new DeleteMessageCommand({
        QueueUrl: queueUrl,
        ReceiptHandle: receiptHandle,
    });

    await sqsClient.send(command);
};

const extractQueueName = (queueUrl: string): string => {
    const parts = queueUrl.split('/');
    return parts.at(-1) ?? '';
};

export const getDlqUrlFromMainQueue = async (mainQueueUrl: string): Promise<string | null> => {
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
            logger.warn({ dlqArn }, 'Invalid DLQ ARN format');
            return null;
        }

        const region = arnParts[3];
        const accountId = arnParts[4];
        const queueName = arnParts[5];

        return `https://sqs.${region}.amazonaws.com/${accountId}/${queueName}`;
    } catch (error) {
        logger.warn({ err: error }, 'Error getting DLQ URL from RedrivePolicy');
        return null;
    }
};

const getQueueMetric = async (queueUrl: string, metricName: string, startTime: Date, endTime: Date): Promise<number[]> => {
    const queueName = extractQueueName(queueUrl);

    const command = new GetMetricStatisticsCommand({
        Namespace: 'AWS/SQS',
        MetricName: metricName,
        Dimensions: [
            {
                Name: 'QueueName',
                Value: queueName,
            },
        ],
        StartTime: startTime,
        EndTime: endTime,
        Period: 60,
        Statistics: ['Sum'],
    });

    const response = await cloudWatchClient.send(command);
    const datapoints = (response.Datapoints || []).sort((a, b) => (a.Timestamp?.getTime() || 0) - (b.Timestamp?.getTime() || 0));

    const values: number[] = [];
    const minuteMap = new Map<number, number>();

    for (const point of datapoints) {
        if (point.Timestamp && point.Sum !== undefined) {
            const minute = Math.floor(point.Timestamp.getTime() / 60_000);
            minuteMap.set(minute, point.Sum);
        }
    }

    const startMinute = Math.floor(startTime.getTime() / 60_000);
    for (let i = 0; i < 60; i++) {
        const minute = startMinute + i;
        values.push(minuteMap.get(minute) || 0);
    }

    return values;
};

const getApproximateVisibleMessages = async (queueUrl: string): Promise<number> => {
    const command = new GetQueueAttributesCommand({
        QueueUrl: queueUrl,
        AttributeNames: ['ApproximateNumberOfMessages'],
    });

    const response = await sqsClient.send(command);
    const attr = response.Attributes?.ApproximateNumberOfMessages;
    return attr ? Number.parseInt(attr, 10) : 0;
};

const getOldestMessageAge = async (queueUrl: string): Promise<number> => {
    try {
        const queueName = extractQueueName(queueUrl);
        const now = new Date();
        const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);

        const command = new GetMetricStatisticsCommand({
            Namespace: 'AWS/SQS',
            MetricName: 'ApproximateAgeOfOldestMessage',
            Dimensions: [
                {
                    Name: 'QueueName',
                    Value: queueName,
                },
            ],
            StartTime: fiveMinutesAgo,
            EndTime: now,
            Period: 60,
            Statistics: ['Average'],
        });

        const response = await cloudWatchClient.send(command);
        const datapoints = response.Datapoints || [];

        if (datapoints.length === 0) {
            return 0;
        }

        const sorted = datapoints.sort((a, b) => (b.Timestamp?.getTime() || 0) - (a.Timestamp?.getTime() || 0));
        const latest = sorted[0];
        return latest.Average ? Math.round(latest.Average) : 0;
    } catch {
        return 0;
    }
};

const getMetricTotal = async (queueUrl: string, metricName: string, startTime: Date, endTime: Date): Promise<number> => {
    const queueName = extractQueueName(queueUrl);

    const command = new GetMetricStatisticsCommand({
        Namespace: 'AWS/SQS',
        MetricName: metricName,
        Dimensions: [
            {
                Name: 'QueueName',
                Value: queueName,
            },
        ],
        StartTime: startTime,
        EndTime: endTime,
        Period: 60,
        Statistics: ['Sum'],
    });

    const response = await cloudWatchClient.send(command);
    const datapoints = response.Datapoints || [];

    return datapoints.reduce((sum, point) => sum + (point.Sum || 0), 0);
};

export const getQueueMetrics = async (
    queueUrl: string
): Promise<{
    sparkline: number[];
    sparklineSent: number[];
    sparklineReceived: number[];
    sparklineDeleted: number[];
    messagesLastHour: number;
    messagesLast24h: number;
    approximateVisible: number;
    oldestMessageAge: number;
    messagesSentLastHour: number;
    messagesSentLast24h: number;
    messagesReceivedLastHour: number;
    messagesReceivedLast24h: number;
    messagesDeletedLastHour: number;
    messagesDeletedLast24h: number;
    messagesSentLast60s: number;
    messagesReceivedLast60s: number;
    messagesDeletedLast60s: number;
}> => {
    const now = new Date();
    const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const oneMinuteAgo = new Date(now.getTime() - 60 * 1000);

    const [sparklineSent, sparklineReceived, sparklineDeleted] = await Promise.all([
        getQueueMetric(queueUrl, 'NumberOfMessagesSent', oneHourAgo, now),
        getQueueMetric(queueUrl, 'NumberOfMessagesReceived', oneHourAgo, now),
        getQueueMetric(queueUrl, 'NumberOfMessagesDeleted', oneHourAgo, now),
    ]);

    const sparkline = sparklineReceived;

    const [messagesReceivedLast60s, messagesSentLast60s, messagesDeletedLast60s] = await Promise.all([
        getMetricTotal(queueUrl, 'NumberOfMessagesReceived', oneMinuteAgo, now),
        getMetricTotal(queueUrl, 'NumberOfMessagesSent', oneMinuteAgo, now),
        getMetricTotal(queueUrl, 'NumberOfMessagesDeleted', oneMinuteAgo, now),
    ]);

    const [messagesReceivedLastHour, messagesSentLastHour, messagesDeletedLastHour] = await Promise.all([
        getMetricTotal(queueUrl, 'NumberOfMessagesReceived', oneHourAgo, now),
        getMetricTotal(queueUrl, 'NumberOfMessagesSent', oneHourAgo, now),
        getMetricTotal(queueUrl, 'NumberOfMessagesDeleted', oneHourAgo, now),
    ]);

    const [messagesReceivedLast24h, messagesSentLast24h, messagesDeletedLast24h] = await Promise.all([
        getMetricTotal(queueUrl, 'NumberOfMessagesReceived', oneDayAgo, now),
        getMetricTotal(queueUrl, 'NumberOfMessagesSent', oneDayAgo, now),
        getMetricTotal(queueUrl, 'NumberOfMessagesDeleted', oneDayAgo, now),
    ]);

    const approximateVisible = await getApproximateVisibleMessages(queueUrl);
    const oldestMessageAge = await getOldestMessageAge(queueUrl);

    return {
        sparkline,
        sparklineSent,
        sparklineReceived,
        sparklineDeleted,
        messagesLastHour: messagesReceivedLastHour,
        messagesLast24h: messagesReceivedLast24h,
        approximateVisible,
        oldestMessageAge,
        messagesSentLastHour,
        messagesSentLast24h,
        messagesReceivedLastHour,
        messagesReceivedLast24h,
        messagesDeletedLastHour,
        messagesDeletedLast24h,
        messagesSentLast60s,
        messagesReceivedLast60s,
        messagesDeletedLast60s,
    };
};
