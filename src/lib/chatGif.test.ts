import test from 'node:test';
import assert from 'node:assert/strict';
import { chatGif, gifInput } from './chatGif';

test('GIF drafts preserve the caption, message limit and selected attachment', () => {
  let text = '[gif:focus] study';
  const field = gifInput(text, value => { text = value; });
  assert.equal(field.value, 'study');
  assert.equal(field.maxLength + '[gif:focus] '.length, 300);
  field.onChange({ target: { value: 'ready!' } });
  assert.equal(chatGif(text)?.caption, 'ready!');
  assert.equal(chatGif(text)?.src, '/chat/focus.gif');
  assert.equal(chatGif('[gif:focus]')?.caption, '');
  assert.equal(chatGif('[gif:constructor]'), null);
});

test('direct GIF links accept only supported HTTPS media hosts', () => {
  for (const url of ['https://media.tenor.com/a/b.gif', 'https://media2.giphy.com/media/a.gif?x=2']) {
    assert.equal(chatGif(url)?.external, true);
  }
  for (const url of ['http://media.tenor.com/a.gif','https://media.tenor.com.example.org/a.gif',
    'https://media.giphy.com/a.html', 'https://media.tenor.com/a.gif message', 'regular text']) {
    assert.equal(chatGif(url), null);
  }
});
