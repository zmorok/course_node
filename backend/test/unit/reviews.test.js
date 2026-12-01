import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  reviewInput,
  reviewParams,
  publicReviewQuery,
  ownReviewQuery,
} from '../../src/validators/reviews.js';

test('отзывы требуют целую оценку 1–5 и непустой ограниченный текст без подмены адресата, автора, заказа и медиа', () => {
  assert.deepEqual(
    { ...reviewInput({ rating: 4, text: ' Хорошая работа ' }) },
    { rating: 4, text: 'Хорошая работа', fileIds: [] },
  );
  for (const body of [
    { rating: 0, text: 'x' },
    { rating: 6, text: 'x' },
    { rating: 4.5, text: 'x' },
    { rating: '5', text: 'x' },
    { rating: 5, text: '' },
    { rating: 5, text: 'x'.repeat(5001) },
    { rating: 5, text: 'a\u0000' },
    { rating: 5, text: 'x', recipientId: randomUUID() },
    { rating: 5, text: 'x', authorId: randomUUID() },
    { rating: 5, text: 'x', orderId: randomUUID() },
    { rating: 5, text: 'x', deletedAt: null },
    { rating: 5, text: 'x', mediaJson: '[]' },
  ]) {
    assert.throws(() => reviewInput(body));
  }
});
test('списки отзывов валидируют режим, направление и пагинацию и отклоняют подмену идентификатора', () => {
  assert.equal(publicReviewQuery({}).mode, 'freelancer');
  assert.equal(ownReviewQuery({}).direction, 'received');
  assert.equal(ownReviewQuery({ mode: 'freelancer', direction: 'written', page: '2' }).page, 2);
  for (const query of [
    { mode: 'admin' },
    { direction: 'all' },
    { page: '0' },
    { pageSize: '25' },
    { authorId: randomUUID() },
    { recipientId: randomUUID() },
    { mode: ['customer', 'freelancer'] },
  ]) {
    assert.throws(() => ownReviewQuery(query));
  }
  assert.throws(() => publicReviewQuery({ direction: 'written' }));
});
test('команды отзывов используют валидированный UUID без клиентской подмены связей', () => {
  const id = randomUUID();

  assert.equal(reviewParams({ reviewId: id }).reviewId, id);
  assert.throws(() => reviewParams({ reviewId: '123' }));
  assert.throws(() => reviewParams({ reviewId: id, orderId: id }));
});
