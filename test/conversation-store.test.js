import assert from 'node:assert/strict';
import test from 'node:test';
import { dynamoConversationStore, memoryConversationStore } from '../src/conversation-store.js';

const settings = {
    awsRegion: 'ap-south-1', conversationTable: 'OvenSlotConversations',
    conversationTtlDays: 30, conversationHistoryLimit: 4,
};

test('stores DynamoDB conversation history under the phoneNumber partition key', async () => {
    const commands = [];
    const client = {
        async send(command) {
            commands.push(command);
            if (command.constructor.name === 'GetCommand') return { Item: {
                phoneNumber: '15550001234', state: { step: 'quantity' }, updatedAt: 100,
                history: [{ direction: 'customer', text: '1', timestamp: 100 }],
            } };
            return {};
        },
    };
    const store = dynamoConversationStore(settings, client);
    const current = await store.get('15550001234');
    assert.deepEqual(current.state, { step: 'quantity' });
    assert.deepEqual(commands[0].input.Key, { phoneNumber: '15550001234' });
    assert.equal(commands[0].input.ConsistentRead, true);

    const history = Array.from({ length: 6 }, (_, index) => ({ text: String(index) }));
    await store.save('15550001234', { state: { step: 'pickup' }, updatedAt: 1_000, history });
    const put = commands[1].input;
    assert.equal(put.TableName, 'OvenSlotConversations');
    assert.equal(put.Item.phoneNumber, '15550001234');
    assert.deepEqual(put.Item.state, { step: 'pickup' });
    assert.deepEqual(put.Item.history, history.slice(-4));
    assert.equal(put.Item.expiresAt, Math.floor((1_000 + 30 * 24 * 60 * 60_000) / 1000));
    assert.match(put.ConditionExpression, /updatedAt <= :updatedAt/);
});

test('memory conversation store mirrors bounded history behavior for local tests', async () => {
    const store = memoryConversationStore(2);
    await store.save('15550001234', {
        state: { step: 'product' }, updatedAt: 10,
        history: [{ text: 'old' }, { text: 'customer' }, { text: 'ovenslot' }],
    });
    const result = await store.get('15550001234');
    assert.deepEqual(result.history, [{ text: 'customer' }, { text: 'ovenslot' }]);
    result.state.step = 'mutated';
    assert.deepEqual((await store.get('15550001234')).state, { step: 'product' });
});
