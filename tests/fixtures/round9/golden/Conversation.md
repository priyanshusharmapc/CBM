*ChatGPT · gpt-fake*

# R9 corpus: \*every\* \<type\> \& feature

21 Sep 2026 · 11 messages

## Conversation

### You · #1

Please format this:\
&#160;&#160;\- two leading spaces keep\
\*\*not bold\*\* \_not italic\_ \# not heading\
1\. not a list\
\| not \| a table \|\
\<b\>not html\</b\> \& entities \&amp; stay\
\\(x\\) and \$y\$ are typed text\
\---\
line after rule

### ChatGPT · #3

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

### You · #4

![fake-diagram.png](Attachments/fake-diagram.png)

**Image** · `fake-diagram.png` · `image/png` · 70 bytes · [open file](Attachments/fake-diagram.png)

Edited question with an image attached.

**Attachment** · `fake-notes.txt` · `text/plain`

### ChatGPT · #7

```
import math
print(math.pi)
```

### ChatGPT · #9

#### Fake Doc

##### Canvas title

Canvas body with **bold**.

Technical structure:

```json
{"name": "Fake Doc", "type": "document", "content": "# Canvas title\n\nCanvas body with **bold**."}
```

### ChatGPT · #10

```
search("fake query")
```

### ChatGPT · #12

Final answer with a citation \[cite: turn0search0\] and a table:

| k | v |
|---|---|
| a | 1 |

### You · #13

This is a voice message transcript.

**Voice message**

### ChatGPT · #14

Voice reply transcript with *markdown-looking* text.

### ChatGPT · #15

##### Deep research report

Findings paragraph with **bold**.

| Metric | Value |
| --- | --- |
| m | 1 |

```python
print('dr')
```

### ChatGPT · #17

Last message.
