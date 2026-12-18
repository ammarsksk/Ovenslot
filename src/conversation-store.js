import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';

const day = 24 * 60 * 60_000;

function key(value) {
    if (typeof value !== 'string' || !value.length || value.length > 128) {
        throw new Error('A valid WhatsApp phone number is required for conversation storage.');
    }
    return value;
}

function copy(value) {
    return value === undefined ? undefined : structuredClone(value);
}

export function conversationEntry(job, reply) {
    return [
        { direction: 'customer', messageId: job.id, text: job.displayText || job.text, timestamp: job.timestamp },
        { direction: 'ovenslot', inReplyTo: job.id, text: reply, timestamp: job.timestamp },
    ];
}

export function memoryConversationStore(limit = 50) {
    const items = new Map();
    return {
        async get(phoneNumber) {
            return copy(items.get(key(phoneNumber)));
        },
        async save(phoneNumber, value) {
            const current = items.get(key(phoneNumber));
            if (current && current.updatedAt > value.updatedAt) return false;
            items.set(phoneNumber, {
                state: copy(value.state), updatedAt: value.updatedAt,
                history: copy((value.history || []).slice(-limit)),
            });
            return true;
        },
    };
}

export function dynamoConversationStore(settings, documentClient) {
    const client = documentClient || DynamoDBDocumentClient.from(
        new DynamoDBClient({ region: settings.awsRegion }),
        { marshallOptions: { removeUndefinedValues: true } },
    );
    const table = settings.conversationTable;
    const limit = settings.conversationHistoryLimit;
    const ttl = settings.conversationTtlDays * day;

    return {
        async get(phoneNumber) {
            const result = await client.send(new GetCommand({
                TableName: table, Key: { phoneNumber: key(phoneNumber) }, ConsistentRead: true,
            }));
            if (!result.Item) return undefined;
            return {
                state: result.Item.state && typeof result.Item.state === 'object' ? result.Item.state : {},
                updatedAt: Number(result.Item.updatedAt) || 0,
                history: Array.isArray(result.Item.history) ? result.Item.history : [],
            };
        },
        async save(phoneNumber, value) {
            const updatedAt = Number(value.updatedAt);
            if (!Number.isFinite(updatedAt) || updatedAt <= 0) throw new Error('Invalid conversation timestamp.');
            await client.send(new PutCommand({
                TableName: table,
                Item: {
                    phoneNumber: key(phoneNumber), state: value.state || {}, updatedAt,
                    expiresAt: Math.floor((updatedAt + ttl) / 1000),
                    history: (value.history || []).slice(-limit),
                },
                ConditionExpression: 'attribute_not_exists(phoneNumber) OR updatedAt <= :updatedAt',
                ExpressionAttributeValues: { ':updatedAt': updatedAt },
            }));
            return true;
        },
    };
}
