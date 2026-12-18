
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, QueryCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';

export class Conflict extends Error {
    constructor() {
        super('The schedule changed. Refresh and try again.');
        this.name = 'Conflict';
    }
}

const publicItem = item => {
    if (!item) return undefined;
    const { pk, sk, ...value } = item;
    return value;
};

export function dynamoStore(table, client, bakery = 'OVENSLOT') {
    const document = client ?? DynamoDBDocumentClient.from(new DynamoDBClient({}), {
        marshallOptions: { removeUndefinedValues: true },
    });
    const key = sk => ({ pk: bakery, sk });
    return {
        async get(sk) {
            const result = await document.send(new GetCommand({ TableName: table, Key: key(sk), ConsistentRead: true }));
            return publicItem(result.Item);
        },
        async list(prefix) {
            const values = [];
            let start;
            do {
                const result = await document.send(new QueryCommand({
                    TableName: table, ConsistentRead: true, ExclusiveStartKey: start,
                    KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
                    ExpressionAttributeValues: { ':pk': bakery, ':prefix': prefix },
                }));
                values.push(...(result.Items ?? []).map(publicItem));
                start = result.LastEvaluatedKey;
            } while (start);
            return values;
        },
        async commit(writes) {
            if (writes.length > 100) throw new Error('This change touches more than 100 records. Apply smaller changes.');
            try {
                await document.send(new TransactWriteCommand({
                    TransactItems: writes.map(({ id, value, from, check }) => check ? ({ ConditionCheck: { TableName: table, Key: key(id), ...(from === undefined ? { ConditionExpression: 'attribute_not_exists(pk)' } : { ConditionExpression: 'v = :version', ExpressionAttributeValues: { ':version': from } }) } }) : ({
                        Put: {
                            TableName: table,
                            Item: { ...value, ...key(id), v: (from ?? 0) + 1 },
                            ...(from === undefined ? { ConditionExpression: 'attribute_not_exists(pk)' } : {
                                ConditionExpression: 'v = :version',
                                ExpressionAttributeValues: { ':version': from },
                            }),
                        },
                    })),
                }));
            } catch (error) {
                if (error.name === 'TransactionCanceledException' &&
                    error.CancellationReasons?.some(reason => ['ConditionalCheckFailed', 'TransactionConflict'].includes(reason.Code))) {
                    throw new Conflict();
                }
                throw error;
            }
        },
    };
}

export function memoryStore() {
    const items = new Map();
    return {
        async get(id) { return structuredClone(items.get(id)); },
        async list(prefix) {
            return [...items].filter(([id]) => id.startsWith(prefix)).map(([, item]) => structuredClone(item));
        },
        async commit(writes) {
            if (new Set(writes.map(write => write.id)).size !== writes.length) throw new Error('Duplicate transaction key.');
            if (writes.some(({ id, from }) => items.get(id)?.v !== from)) throw new Conflict();
            for (const { id, value, from, check } of writes) if (!check) items.set(id, { ...structuredClone(value), v: (from ?? 0) + 1 });
        },
    };
}
