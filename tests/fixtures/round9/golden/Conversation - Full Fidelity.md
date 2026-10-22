# R9 corpus: \*every\* \<type\> \& feature

## Conversation metadata

- Title: `R9 corpus: *every* <type> & feature`
- Conversation ID: `conv-r9-corpus`
- Markdown profile: full-fidelity
- Serializer: project-owned canonical markdown t032-1
- Human-readable path: t034-1
- Fidelity events: t035-1
- Active path: provider-designated current node last.
- Off-path or unlinked messages omitted from this transcript: 2 (u2a, a2a). Full content remains in Normalized Conversation.json and was not truncated.
- Created: 1790000000; UTC derived from source seconds: 2026-09-21T14:13:20.000Z; local time: 2026-09-21 19:43:20 Asia/Kolkata (UTC+05:30)
- Updated: 1790000052; UTC derived from source seconds: 2026-09-21T14:14:12.000Z; local time: 2026-09-21 19:44:12 Asia/Kolkata (UTC+05:30)
- Archived: yes
- Starred: no
- Pinned: no
- Product build: `r9-corpus-build`

## Prompt Index

Active path: provider-designated current node last.

Off-path or unlinked messages omitted from this transcript: 2 (u2a, a2a). Full content remains in Normalized Conversation.json and was not truncated.

### Prompt for message 1

- Message Number: 1
- Exchange Number: 1
- [Jump to message 1](#message-1)

Verbatim text block 1 of 1:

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

### Prompt for message 4

- Message Number: 4
- Exchange Number: 2
- [Jump to message 4](#message-4)

Verbatim text block 1 of 1:

```
Edited question with an image attached.
```

### Prompt for message 13

- Message Number: 13
- Exchange Number: 3
- [Jump to message 13](#message-13)

Verbatim text block 1 of 1:

```
This is a voice message transcript.
```

## Transcript

### Message 1

- Message Number: 1
- Exchange Number: 1
- Role: User
- Message ID: `u1`
- Created: 1790000001; UTC derived from source seconds: 2026-09-21T14:13:21.000Z; local time: 2026-09-21 19:43:21 Asia/Kolkata (UTC+05:30)
- Updated: 1790000001; UTC derived from source seconds: 2026-09-21T14:13:21.000Z; local time: 2026-09-21 19:43:21 Asia/Kolkata (UTC+05:30)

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

- Message Number: 2
- Exchange Number: 1
- Role: System
- Message ID: `sys`
- Created: 1790000001.5; UTC derived from source seconds: 2026-09-21T14:13:21.500Z; local time: 2026-09-21 19:43:21 Asia/Kolkata (UTC+05:30)
- Updated: 1790000001.5; UTC derived from source seconds: 2026-09-21T14:13:21.500Z; local time: 2026-09-21 19:43:21 Asia/Kolkata (UTC+05:30)

**Tool result**

- Tool name: `user_editable_context`
- Call ID: unavailable

```json
{"content_type":"user_editable_context","user_instructions":"Fake instructions","user_profile":"Fake profile"}
```

### Message 3

- Message Number: 3
- Exchange Number: 1
- Role: Assistant
- Message ID: `a1`
- Created: 1790000002; UTC derived from source seconds: 2026-09-21T14:13:22.000Z; local time: 2026-09-21 19:43:22 Asia/Kolkata (UTC+05:30)
- Updated: 1790000002; UTC derived from source seconds: 2026-09-21T14:13:22.000Z; local time: 2026-09-21 19:43:22 Asia/Kolkata (UTC+05:30)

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

- Message Number: 4
- Exchange Number: 2
- Role: User
- Message ID: `u2b`
- Created: 1790000020; UTC derived from source seconds: 2026-09-21T14:13:40.000Z; local time: 2026-09-21 19:43:40 Asia/Kolkata (UTC+05:30)
- Updated: 1790000020; UTC derived from source seconds: 2026-09-21T14:13:40.000Z; local time: 2026-09-21 19:43:40 Asia/Kolkata (UTC+05:30)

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

- Message Number: 5
- Exchange Number: 2
- Role: Assistant
- Message ID: `th`
- Created: 1790000021; UTC derived from source seconds: 2026-09-21T14:13:41.000Z; local time: 2026-09-21 19:43:41 Asia/Kolkata (UTC+05:30)
- Updated: 1790000021; UTC derived from source seconds: 2026-09-21T14:13:41.000Z; local time: 2026-09-21 19:43:41 Asia/Kolkata (UTC+05:30)

**Provider-exposed reasoning summary**

Planning

```json
{"sourceType":"thoughts","thoughtIndex":0}
```

### Message 6

- Message Number: 6
- Exchange Number: 2
- Role: Assistant
- Message ID: `rr`
- Created: 1790000022; UTC derived from source seconds: 2026-09-21T14:13:42.000Z; local time: 2026-09-21 19:43:42 Asia/Kolkata (UTC+05:30)
- Updated: 1790000022; UTC derived from source seconds: 2026-09-21T14:13:42.000Z; local time: 2026-09-21 19:43:42 Asia/Kolkata (UTC+05:30)

**Provider-exposed reasoning summary**

Thought for 2 seconds

```json
{"sourceType":"reasoning_recap"}
```

### Message 7

- Message Number: 7
- Exchange Number: 2
- Role: Assistant
- Message ID: `code`
- Created: 1790000023; UTC derived from source seconds: 2026-09-21T14:13:43.000Z; local time: 2026-09-21 19:43:43 Asia/Kolkata (UTC+05:30)
- Updated: 1790000023; UTC derived from source seconds: 2026-09-21T14:13:43.000Z; local time: 2026-09-21 19:43:43 Asia/Kolkata (UTC+05:30)

```
import math
print(math.pi)
```

### Message 8

- Message Number: 8
- Exchange Number: 2
- Role: Tool
- Message ID: `ex`
- Created: 1790000024; UTC derived from source seconds: 2026-09-21T14:13:44.000Z; local time: 2026-09-21 19:43:44 Asia/Kolkata (UTC+05:30)
- Updated: 1790000024; UTC derived from source seconds: 2026-09-21T14:13:44.000Z; local time: 2026-09-21 19:43:44 Asia/Kolkata (UTC+05:30)

**Execution output**

- Stream: `result`
- Exit code: unavailable

```result
3.141592653589793
```

### Message 9

- Message Number: 9
- Exchange Number: 2
- Role: Assistant
- Message ID: `canvas`
- Created: 1790000025; UTC derived from source seconds: 2026-09-21T14:13:45.000Z; local time: 2026-09-21 19:43:45 Asia/Kolkata (UTC+05:30)
- Updated: 1790000025; UTC derived from source seconds: 2026-09-21T14:13:45.000Z; local time: 2026-09-21 19:43:45 Asia/Kolkata (UTC+05:30)

```json
{"name": "Fake Doc", "type": "document", "content": "# Canvas title\n\nCanvas body with **bold**."}
```

### Message 10

- Message Number: 10
- Exchange Number: 2
- Role: Assistant
- Message ID: `search`
- Created: 1790000026; UTC derived from source seconds: 2026-09-21T14:13:46.000Z; local time: 2026-09-21 19:43:46 Asia/Kolkata (UTC+05:30)
- Updated: 1790000026; UTC derived from source seconds: 2026-09-21T14:13:46.000Z; local time: 2026-09-21 19:43:46 Asia/Kolkata (UTC+05:30)

```
search("fake query")
```

### Message 11

- Message Number: 11
- Exchange Number: 2
- Role: Tool
- Message ID: `quote`
- Created: 1790000027; UTC derived from source seconds: 2026-09-21T14:13:47.000Z; local time: 2026-09-21 19:43:47 Asia/Kolkata (UTC+05:30)
- Updated: 1790000027; UTC derived from source seconds: 2026-09-21T14:13:47.000Z; local time: 2026-09-21 19:43:47 Asia/Kolkata (UTC+05:30)

**Tool result**

- Tool name: `tether_quote`
- Call ID: unavailable

```json
{"content_type":"tether_quote","domain":"example.com","text":"Quoted text.","title":"Quoted Page","url":"https://example.com/q"}
```

### Message 12

- Message Number: 12
- Exchange Number: 2
- Role: Assistant
- Message ID: `a3`
- Created: 1790000028; UTC derived from source seconds: 2026-09-21T14:13:48.000Z; local time: 2026-09-21 19:43:48 Asia/Kolkata (UTC+05:30)
- Updated: 1790000028; UTC derived from source seconds: 2026-09-21T14:13:48.000Z; local time: 2026-09-21 19:43:48 Asia/Kolkata (UTC+05:30)

Final answer with a citation \[cite: turn0search0\] and a table:

| k | v |
|---|---|
| a | 1 |

### Message 13

- Message Number: 13
- Exchange Number: 3
- Role: User
- Message ID: `voice`
- Created: 1790000040; UTC derived from source seconds: 2026-09-21T14:14:00.000Z; local time: 2026-09-21 19:44:00 Asia/Kolkata (UTC+05:30)
- Updated: 1790000040; UTC derived from source seconds: 2026-09-21T14:14:00.000Z; local time: 2026-09-21 19:44:00 Asia/Kolkata (UTC+05:30)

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

- Message Number: 14
- Exchange Number: 3
- Role: Assistant
- Message ID: `avoice`
- Created: 1790000041; UTC derived from source seconds: 2026-09-21T14:14:01.000Z; local time: 2026-09-21 19:44:01 Asia/Kolkata (UTC+05:30)
- Updated: 1790000041; UTC derived from source seconds: 2026-09-21T14:14:01.000Z; local time: 2026-09-21 19:44:01 Asia/Kolkata (UTC+05:30)

Voice reply transcript with *markdown-looking* text.

### Message 15

- Message Number: 15
- Exchange Number: 3
- Role: Assistant
- Message ID: `dr`
- Created: 1790000050; UTC derived from source seconds: 2026-09-21T14:14:10.000Z; local time: 2026-09-21 19:44:10 Asia/Kolkata (UTC+05:30)
- Updated: 1790000050; UTC derived from source seconds: 2026-09-21T14:14:10.000Z; local time: 2026-09-21 19:44:10 Asia/Kolkata (UTC+05:30)

##### Deep research report

Findings paragraph with **bold**.

| Metric | Value |
| --- | --- |
| m | 1 |

```python
print('dr')
```

### Message 16

- Message Number: 16
- Exchange Number: 3
- Role: Tool
- Message ID: `empty`
- Created: 1790000051; UTC derived from source seconds: 2026-09-21T14:14:11.000Z; local time: 2026-09-21 19:44:11 Asia/Kolkata (UTC+05:30)
- Updated: 1790000051; UTC derived from source seconds: 2026-09-21T14:14:11.000Z; local time: 2026-09-21 19:44:11 Asia/Kolkata (UTC+05:30)

This message has no visible content in this profile (the provider sent empty text).

### Message 17

- Message Number: 17
- Exchange Number: 3
- Role: Assistant
- Message ID: `last`
- Created: 1790000052; UTC derived from source seconds: 2026-09-21T14:14:12.000Z; local time: 2026-09-21 19:44:12 Asia/Kolkata (UTC+05:30)
- Updated: 1790000052; UTC derived from source seconds: 2026-09-21T14:14:12.000Z; local time: 2026-09-21 19:44:12 Asia/Kolkata (UTC+05:30)

Last message.
