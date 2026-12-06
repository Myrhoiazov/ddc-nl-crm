import assert from 'node:assert/strict';
import test from 'node:test';
import { createEventSchema } from './event.schema';
import { updateEventSchema } from './manage.schema';

test('an event accepts an https refund policy link and an empty one', () => {
    const created = createEventSchema.parse({ title: 'Gala', refundPolicyUrl: ' https://site.example/retour ' });
    assert.equal(created.refundPolicyUrl, 'https://site.example/retour');
    assert.equal(updateEventSchema.parse({ refundPolicyUrl: '' }).refundPolicyUrl, '');
    assert.equal(updateEventSchema.parse({ refundPolicyUrl: null }).refundPolicyUrl, null);
});

test('a refund policy link must be https without credentials', () => {
    ['http://site.example/retour', 'javascript:alert(1)', 'https://user:pass@site.example/', 'retour'].forEach((refundPolicyUrl) => {
        assert.equal(updateEventSchema.safeParse({ refundPolicyUrl }).success, false, refundPolicyUrl);
    });
    assert.equal(createEventSchema.safeParse({ title: 'Gala', refundPolicyUrl: `https://site.example/${'a'.repeat(500)}` }).success, false);
});
