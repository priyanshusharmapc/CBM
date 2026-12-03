# R9 corpus: \*every\* \<type\> \& feature

## Conversation details

- Conversation ID: `conv-r9-corpus`
- Created: 2026-09-21 19:43:20 Asia/Kolkata (UTC+05:30)
- Updated: 2026-09-21 19:44:12 Asia/Kolkata (UTC+05:30)
- Archived: yes · Starred: no · Pinned: no
- Source: `openai-export` · Raw byte authority `canonical-object`
- Raw SHA-256: `b0e63458f60e3f257c18347f1fec9636e2aafe97235ca6d2c46c225a0ebe67b5`
- Current node: `last`
- Messages: 17 · Turns: 3 · Alternate branches: 1
- Off-path or unlinked messages omitted from this transcript: 2 (u2a, a2a). Full content remains in Normalized Conversation.json and was not truncated.
- Product build: `r9-corpus-build`

## Prompt Index

### Turn 1 · [Message 1](#message-1)

```
Please format this:
  - two leading spaces keep
**not bold** _not italic_ # not heading
1. not a list
| not | a table |
<b>not html</b> & entities &amp; stay
\(x\) and $y$ are typed text
---
line after rule
```

### Turn 2 · [Message 4](#message-4)

```
Edited question with an image attached.
```

### Turn 3 · [Message 13](#message-13)

```
This is a voice message transcript.
```

## Transcript

### Message 1

- Turn 1 · **User** · 2026-09-21 19:43:21 Asia/Kolkata (UTC+05:30) · ID `u1`

Please format this:\
&#160;&#160;\- two leading spaces keep\
\*\*not bold\*\* \_not italic\_ \# not heading\
1\. not a list\
\| not \| a table \|\
\<b\>not html\</b\> \& entities \&amp; stay\
\\(x\\) and \$y\$ are typed text\
\---\
line after rule

### Message 2

- Turn 1 · **System** · 2026-09-21 19:43:21 Asia/Kolkata (UTC+05:30) · ID `sys`

**Tool result**

- Tool name: `user_editable_context`
- Call ID: unavailable

```json
{"content_type":"user_editable_context","user_instructions":"Fake instructions","user_profile":"Fake profile"}
```

### Message 3

- Turn 1 · **Assistant** · 2026-09-21 19:43:22 Asia/Kolkata (UTC+05:30) · ID `a1`

#### Heading level one
##### Heading level two
###### Heading three with `code` and **bold**
###### Four
###### Five
###### Six

#### Setext heading

A paragraph with **bold**, *italic*, ***both***, ~~strike~~, `inline code`, ``code with ` backtick``, and a [link](https://example.com/a_b?x=1&y=2 "Title").
Autolink <https://example.org/path> and bare www.example.net and https://bare.example.com/x.
Escapes stay literal: \*not bold\*, \_not italic\_, 1\. not a list, \# not a heading, \\backslash.
Currency: it costs \$5 and \$10 (not math). Inline math $a_i^2 + b_{j}$ and $e^{i\pi}+1=0$.

$$
\int_0^1 x^2\,dx = \frac{1}{3}
$$

$$
\sum_{k=1}^{n} k = \frac{n(n+1)}{2}
$$

> A blockquote with **bold**
> > and a nested quote
>
> - list inside quote

1. First ordered
2. Second ordered
   - nested bullet
     - deeper bullet
       1. deepest ordered
3. Third ordered

7. starts at seven
8. eight

- [ ] task open
- [x] task done
* star bullet
+ plus bullet

| Left | Center | Right | Code |
| :--- | :----: | ----: | ---- |
| a \| pipe | **b** | 3.14 | `x|y` |
| é ü 中文 | $x^2$ | 😀 | `a\|b` |

```python
def f(x: int) -> int:
    # comment with $dollar and \(not math\)
    return x ** 2
```

```typescript
const x: Array<string> = ["<b>", "*"];
```

```bash
echo "$HOME" | grep -E '^/home'
```

```json
{"k": [1, 2, {"n": null}]}
```

```diff
- old
+ new
```

````markdown
```nested fence```
````

~~~
tilde fence, no language
~~~

    indented code block line

HTML-looking text: &lt;div class="x">not html&lt;/div>, &lt;script>alert(1)&lt;/script>, a < b > c, x&lt;y.

Footnote reference[^m3-1].

[^m3-1]: The footnote text.

---

![Diagram alt](https://example.com/img.png)

Citation marker: see the source \[cite: turn0search0, turn0news3\] for details.

:::writing{variant="document" id="1" title="Doc"}
Directive body stays.
:::

RTL: مرحبا بالعالم and עברית mixed with English.
Emoji ZWJ: 👩‍👩‍👧‍👦 flags 🇮🇳 skin 👍🏽.
Very long line: lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum lorem-ipsum

```js
// unterminated fence at end of message
console.log("still code");
```

### Message 4

- Turn 2 · **User** · 2026-09-21 19:43:40 Asia/Kolkata (UTC+05:30) · ID `u2b`

**Image**

![fake-diagram.png](Attachments/fake-diagram.png)

- Stored file: [fake-diagram.png](Attachments/fake-diagram.png)
- Original name: `fake-diagram.png`
- MIME type: `image/png`
- Byte size: 70
- SHA-256: `73afd8e9cd5ed3158436c17196d5526747ec3509ce80c45c9a67c9da43a7f2f2`
- Source ID: `sediment://file_00000000aaaa`
- Provider ID: `file_00000000aaaa`
- Category: `other`
- Source category: `image_asset_pointer`

Edited question with an image attached.

**Attachment**

- Original name: `fake-notes.txt`
- MIME type: `text/plain`
- Byte size: unavailable
- SHA-256: unavailable
- Source ID: `file-service://file_00000000bbbb`
- Provider ID: `file_00000000bbbb`
- Category: `other`
- Source category: `metadata.attachments`

### Message 5

- Turn 2 · **Assistant** · 2026-09-21 19:43:41 Asia/Kolkata (UTC+05:30) · ID `th`

**Provider-exposed reasoning summary**

Planning

```json
{"sourceType":"thoughts","thoughtIndex":0}
```

### Message 6

- Turn 2 · **Assistant** · 2026-09-21 19:43:42 Asia/Kolkata (UTC+05:30) · ID `rr`

**Provider-exposed reasoning summary**

Thought for 2 seconds

```json
{"sourceType":"reasoning_recap"}
```

### Message 7

- Turn 2 · **Assistant** · 2026-09-21 19:43:43 Asia/Kolkata (UTC+05:30) · ID `code`

```
import math
print(math.pi)
```

### Message 8

- Turn 2 · **Tool** · 2026-09-21 19:43:44 Asia/Kolkata (UTC+05:30) · ID `ex`

**Execution output**

- Stream: `result`
- Exit code: unavailable

```result
3.141592653589793
```

### Message 9

- Turn 2 · **Assistant** · 2026-09-21 19:43:45 Asia/Kolkata (UTC+05:30) · ID `canvas`

#### Fake Doc

##### Canvas title

Canvas body with **bold**.

Technical structure:

```json
{"name": "Fake Doc", "type": "document", "content": "# Canvas title\n\nCanvas body with **bold**."}
```

### Message 10

- Turn 2 · **Assistant** · 2026-09-21 19:43:46 Asia/Kolkata (UTC+05:30) · ID `search`

```
search("fake query")
```

### Message 11

- Turn 2 · **Tool** · 2026-09-21 19:43:47 Asia/Kolkata (UTC+05:30) · ID `quote`

**Tool result**

- Tool name: `tether_quote`
- Call ID: unavailable

```json
{"content_type":"tether_quote","domain":"example.com","text":"Quoted text.","title":"Quoted Page","url":"https://example.com/q"}
```

### Message 12

- Turn 2 · **Assistant** · 2026-09-21 19:43:48 Asia/Kolkata (UTC+05:30) · ID `a3`

Final answer with a citation \[cite: turn0search0\] and a table:

| k | v |
|---|---|
| a | 1 |

[Example Source](https://example.com/source).

### Message 13

- Turn 3 · **User** · 2026-09-21 19:44:00 Asia/Kolkata (UTC+05:30) · ID `voice`

This is a voice message transcript.

**Audio transcription**

**Audio asset**

- Original name: unavailable
- MIME type: unavailable
- Byte size: unavailable
- SHA-256: unavailable
- Source ID: `sediment://file_00000000cccc`
- Provider ID: `file_00000000cccc`
- Category: `other`
- Source category: `audio_asset_pointer`
- Duration milliseconds: unavailable

### Message 14

- Turn 3 · **Assistant** · 2026-09-21 19:44:01 Asia/Kolkata (UTC+05:30) · ID `avoice`

Voice reply transcript with *markdown-looking* text.

### Message 15

- Turn 3 · **Assistant** · 2026-09-21 19:44:10 Asia/Kolkata (UTC+05:30) · ID `dr`

##### Deep research report

Findings paragraph with **bold**.

| Metric | Value |
| --- | --- |
| m | 1 |

```python
print('dr')
```

### Message 16

- Turn 3 · **Tool** · 2026-09-21 19:44:11 Asia/Kolkata (UTC+05:30) · ID `empty`

This message has no visible content in this profile (the provider sent empty text).

### Message 17

- Turn 3 · **Assistant** · 2026-09-21 19:44:12 Asia/Kolkata (UTC+05:30) · ID `last`

Last message.

## Other versions

Edited prompts and regenerated replies that are not on the current conversation path. Raw and Normalized JSON keep the complete tree.

### Branch 1 · edited prompt after Message 3

#### Branch 1 · 1

- **User** · 2026-09-21 19:43:30 Asia/Kolkata (UTC+05:30) · ID `u2a`

Original question (edited away)

#### Branch 1 · 2

- **Assistant** · 2026-09-21 19:43:31 Asia/Kolkata (UTC+05:30) · ID `a2a`

Answer to the original question.
