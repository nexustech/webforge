---

id: assistant
title: The assistant
summary: Ask {appName}'s built-in assistant to change your site, and check, keep or undo what it changed.
related: [settings, undo-and-history, version-history, ai-apps, what-you-get]
updated: 2027-01-01
status: partial
---

# The assistant

The assistant is an AI model you can ask to change the site you have open, such as "Make the Hero's title shorter". It makes the changes itself, and each one is a step in [Undo History](undo-and-history.md) named _AI (Assistant): …_, so you can undo it like your own.

It's off until you turn it on, and {appName} shows what it sends, and to whom, before anything is sent.

## Setting it up

Open [Settings](settings.md#assistant) and click **Assistant Settings…**, or click **Set Up the Assistant…** in the assistant's panel. What you change there happens at once, without **Save**.

- **Turn On…** shows what the assistant sends and who receives it. Read it, then click **Turn On**. **Turn Off** stops it at once and deletes its key from this computer. If the key can't be deleted, it stays on this computer, and {appName} says so each time you open **Assistant Settings…** until it's gone: click **Delete Key** to try again, which leaves any key you've saved since. If {appName} can't tell whether the key was deleted, it says that too.
- **Where requests go:**
  - _OpenRouter_, an online service with many AI models. Your own OpenRouter account pays. Click **Sign In with OpenRouter…** and finish in your browser, or **Sign In with a Code…** and paste the code OpenRouter shows.
  - _Ollama on this computer_ or _LM Studio on this computer_: a model running on this computer. Nothing leaves it.
  - _Another server_: a server you name that offers AI models. Enter its **Server address**, starting with `https://`, and click **Use This Server**. If it needs a key, enter it and click **Save Key**. An address starting with `http://` on another computer is unencrypted, so no key is sent to it.
  - If {appName} can't change where requests go, it says so, and they still go where they went before.
  - If you went back to an older version of {appName} and it doesn't have the provider you chose, the assistant is off, and {appName} asks you to choose another. Your monthly limit and what you've answered for each site stay as they were.
- **Model:** choose **The model that answers**. Each shows about what a reply costs, and the ones {appName} has tested say _tested_. A model that costs more than most asks first. If the list can't be read, such as when your server isn't answering, {appName} says why: click **Try Again** to read it again.
- **Monthly limit:** between $1 and $1,000 ($5 at first). {appName} tells you at 80%, and the assistant stops at the limit until next month. A suggestion you cancel, or a reply you stop, still counts toward it: the provider may charge for what it wrote before you stopped it. {appName} counts that as nearly as OpenRouter lets it tell, which may be more than it cost.

Under **Advanced**:

- **Review changes before they're made:** off at first, so the assistant changes your site as it works. Turned on, it shows what it would change and waits for you. See [Reviewing changes first](#reviewing-changes-first).
- **Allow models that may keep requests:** off at first, so only models whose providers don't keep or train on what you send are offered. Turning it on warns you first.
- **An OpenRouter key, instead of signing in:** paste a key from your OpenRouter account and click **Save Key**. The eye button in a key's field shows what you pasted, to check it first, and once the key is saved the field is hidden again.

While {appName} signs you in with a code, or saves a key, the button says so and waits. If a key can't be saved, it stays in its box, hidden, so you can click **Save Key** again: nothing you pasted is lost. If the server didn't answer, {appName} names it and says what to check. A key is only ever sent to the provider you typed it for. If the provider changed before the key was saved, the key isn't kept, and {appName} says so: check which provider is chosen, then enter its key if it needs one. If signing in can't be cancelled, {appName} says so under **Cancel**: click it again.

If {appName} can't turn the assistant on, or can't change the model, the limit or a setting under **Advanced**, it says so beside it, and what you had before stays. Try again.

Each of these buttons, and **Set Limit**, waits for what it needs: until then it's greyed out, and says what to type when you point at it or reach it with Tab.

### When you're asked again

What the assistant sends can grow in a new version of {appName}. When it does, the assistant is off until you've read what's new: the panel says what changed, and **Turn On** turns it on again. Your sign-in, model and limit stay. {appName} asks again in this version because the assistant can now read and write the code of sections and elements made for your site. Custom Code is never sent.

## Each site asks first

The first time you use the assistant on a site, {appName} asks whether to use it there, and says who will receive the site's content. Click **Use on This Site** or **Not Now**. Your answer stays on this computer, never in the site file. A model on this computer doesn't ask, because nothing leaves it. If your answer can't be kept, {appName} says so where you gave it: give it again. If **Stop Using on This Site** can't be kept, {appName} says the assistant is still in use on the site. When you've asked for a rewrite or new words, click **Try Again** to be asked again. That's so after **Not Now** too, in case you change your mind: nothing is sent until you click **Use on This Site**.

**Stop Using on This Site**, at the top of the panel, takes your yes back. **Use on This Site** gives it again.

## Rewriting text

While the assistant is on, the toolbar you see while typing has a **Rewrite…** menu.

1. Select the text to rewrite, up to 4,000 characters.
2. Choose **Friendlier**, **Shorter** or **Fix spelling and grammar**.
3. {appName} shows your text and the assistant's suggestion side by side. Nothing changes yet. A model on this computer or your local network (Ollama, LM Studio, or _Another server_ at a local address) can take a few minutes to start its suggestion, while it reads what {appName} sends: {appName} shows _Writing…_ until it starts, and **Cancel** ends the wait.
4. Click **Use This** to put the suggestion in place of your text, **Try Again** for another, or **Cancel**.

Only the selected text is sent, without its formatting. When you use the suggestion, your line breaks, bullets, numbers, quotations and alignment stay, and so does formatting that all of the selected text has, such as a link or bold. Formatting on only some of the words goes. {appName} says so before you use a suggestion that might lose some.

If the text changes while you're reading, because an AI app edited it, the suggestion isn't used. {appName} says so: select the words again, or click **Copy Suggestion** to keep it.

What you use is one step in Undo History, named _AI (Assistant): …_. Each suggestion counts towards your monthly limit.

## Writing descriptions and alt text

While the assistant is on, [Site Check](site-check.md) offers **Write One…** beside a page without a description and an image without alt text.

- **A page's description:** the assistant writes one from the page's title and text, and {appName} shows it as a search result would.
- **An image's alt text:** the assistant writes it from the image's file name and the text near it. It can't see the image itself, so check it says what the image shows. What you use becomes the image's alt text in [Media](media.md), wherever it's placed.

A model on this computer or your local network can take a few minutes to start, as it can for a rewrite, and **Cancel** ends the wait. Change the text as you like, then click **Use This**, **Try Again** for another, or **Cancel**. What you use is one step in Undo History, named _AI (Assistant): …_. Once you've changed the text, **Esc** asks before throwing your changes away; a draft you haven't touched closes at once, and **Try Again** writes another.

## Writing your pages' words

While the assistant is on, **Start a Site…**'s first step asks you to **Tell us about your business**: a few sentences on what you offer, who for, and what makes you different.

Under it, **Site language** is the language the assistant writes in, and your site's **Language** in [Site Settings](site-settings.md#general). Leave it alone for the English your computer uses. Choose another, such as French, and the assistant writes your home and About pages in it once your site opens. The rest stays in English until you change it: the other pages, the menu, the header, the footer, and the descriptions of your images. If you don't tell it about your business, your site starts with the template's English words. Arabic, Hebrew, Persian and Urdu are written from right to left, but the layout of your site stays left to right.

1. Once your new site opens, the assistant writes the words of its home page and About page from what you said, in place of the template's. The site's question comes first, as {appName} asks it for every site.
2. If there are many words, they come in parts. You can read each part as it comes, and change the words once the writing ends. To end it early, click **Stop Writing**.
3. {appName} shows each one under where it goes, such as _Home · Hero · Title_. Change any of them, or empty one to keep the template's words there.
4. Click **Use These**, **Try Again** for new words, or **Keep the Template's Words**. A model on this computer or your local network can take a few minutes to start, as it can for a rewrite, and **Keep the Template's Words** ends the wait.

If you stop the writing, or a part of it fails, the words already written stay. The others are listed under **Still the template's words**. Click **Write the Rest** to have only those written, or **Use These** to use what you have. If you press **Esc** or click the X of **Words for Your Pages** instead, {appName} asks before the words are thrown away. **Keep the Template's Words** doesn't ask.

If the assistant can't write because of its settings, such as your monthly limit or your sign-in, click **Assistant Settings…** under the message. Put it right there, click **Close**, then click **Write the Rest**, or **Try Again** if nothing was written yet. The words written, and your changes to them, stay as they were. The button is there too when you click **Not Now** as {appName} asks about this site: choose a model on this computer, which doesn't ask. Or click **Write the Rest** or **Try Again** to be asked about this site again.

What you use is one step in Undo History, named _AI (Assistant): Wrote the home and About pages' words_, or _Wrote some of the home and About pages' words_ if some weren't written. The assistant is told your business's name, its kind, what you said, the template's words on those two pages and, for a later part, the words written so far, with any changes you've made to them: nothing else of the site. What you said is kept with your site as its **Style brief**, which the assistant and AI apps read before they style it: change or clear it in [Site Settings](site-settings.md#general). It's never published.

### Examples, never made-up facts

An AI never passes off a made-up fact as yours. If it needs one you didn't give, such as a price, an opening time or a phone number, it writes an example, and {appName} marks that text as one. {appName} also marks any text that holds such a detail it can't find in what you typed in this conversation, or told {appName} when you started the site, in [Site Settings](site-settings.md) or elsewhere on your site, whether the AI said so or not. In a price, any number you didn't give counts, whatever the currency. In a text, a price in figures or in words does, such as £45 or two hundred dollars. On your site, a price is found where it's in a price's own place, or written in a text with its currency or its decimals: £45 or 4.50, not 45 alone. A price only in Site Settings, a page's title or description, or an image's alt text isn't looked for. An answer of the assistant's that you click counts as yours, but a suggestion you click doesn't. **New Conversation** and closing {appName} start again. If something you gave is marked, click **This Is Correct**. A testimonial or a quote an AI writes is always an example, as are the words and names on a **Carousel**'s slides once it gives them the _Testimonials_ layout, and so is a rating it gives, even one you told it. [Site Check](site-check.md)'s **Examples to check** lists each, and publishing waits until you've edited it or clicked **This Is Correct**. What you've checked stays checked until its text or rating changes. On the page, an example has a dotted violet outline and an **Example** chip, but a price has only the chip (see [Examples](editing-on-the-page.md#examples)).

Before you use the words for your pages, {appName} says how many hold examples, and each one has an **Example** badge under where it goes. After a reply, the review card says how many of its changes hold examples, with the same badge on each: click a change to see it on the page.

## Asking for a change

The **Assistant** panel is a tab in the left column, after **Version History**: the sparkles.

1. Select the section or element you mean, if there is one: the assistant is told what's selected and which page you're on.
2. Type what you'd like in **Message the assistant**, and press Enter or click **Send**. Shift+Enter starts a new line. The box grows as you type, so you can read a long message before you send it. Once it's a third of the panel's height, it scrolls instead, and while a message waits to send (below) it keeps to three lines. In a small window it keeps to one line while the panel also says that something couldn't be done.
3. The reply appears as it's written, with what it changed. While you're at the end of the conversation, it keeps to the end as the reply is written, as the changes are shown and as the box below grows. Scroll up to read something earlier and it stays where you are; scroll back to the end and it follows again. When you come back to the panel, or open the site again, the conversation shows its end. Click **Stop** to stop it: changes it has made stay, and can be undone. A question it's waiting on closes, as if you'd clicked **Cancel**. A model on this computer or your local network (Ollama, LM Studio, or _Another server_ at a local address) can take a few minutes to start its first reply, while it reads what {appName} sends: the panel shows _Replying…_ until it starts, and **Stop** ends the wait.

Not sure what to ask? Click **Things You Can Ask…** under the box, or choose **Help › Things You Can Ask the Assistant…**: examples by topic (words, images, sections, pages, the theme with its colours, fonts, corners and animations, and search engines), with a box to search them. **Try It** puts an example in the assistant's box without sending it, so you can change it first. If the assistant isn't set up yet, the panel asks for that first.

While a reply is being written, you can type your next message. Press Enter or click **Send After This Reply**: it waits above the box, under _Sends when this reply finishes_, and is sent by itself when the reply is done. Type another and it's added to the one waiting. Click **Edit** to take it back into the box, or **Remove** to drop it. If you stop the reply, or it fails or reaches your monthly limit, the waiting message goes back into the box, unsent. If the reply holds changes for you to review (see [Reviewing changes first](#reviewing-changes-first)), the message waits until you apply or discard them, under _Sends after you apply or discard_. In a small window only that line shows, with **Remove** and **Edit**: click **Edit** to see the whole message.

Each reply says what it cost, and the top of the panel shows this month's spend against your limit. A reply you stopped, or one that failed part-way, says it cost _at least_ that much: what it was writing when it ended is counted toward the month once OpenRouter says what it charged, or as an estimate when it can't. **New Conversation** starts again, once there's something to start again from. A message that was waiting for you to apply or discard changes goes back into the box.

### When the assistant asks first

If what you asked could mean several things, such as "Make it look more professional", the assistant may ask you one short question before it changes anything. A card under its reply, _The assistant asks_, shows the question and up to four answers, the one it recommends first, marked _Recommended_.

- Click an answer to choose it. To say more, type in **Add a note** first, such as "Keep our logo as it is". You can leave it empty.
- Or type your own answer in **Message the assistant** and press Enter or click **Send as Your Answer**.
- The same reply then carries on with your answer, and the card keeps what you chose.

It may also ask which language your site should be in, if you write to it in another language while your site is in English and its pages still hold a template's words. If you choose another, it changes **Language** in [Site Settings](site-settings.md) too.

Nothing on your site changes while it waits, and it asks about each thing once in a reply. Click **Stop** to end the reply without answering: the card then says _Not answered_. A question doesn't ask your permission for a change: changes that need it ask as they always do.

While it works:

- **It reads before it changes.** It looks at your pages and their sections through the same tools AI apps use, and changes only what you asked.
- **It can switch theme:** ask for a new look, or for a theme that suits your business, and it chooses among the built-in ones by the words you see under each ([Choosing a theme](themes.md#choosing-a-theme)). It isn't told about your own, under **My themes**: choose those in the Theme tab.
- **It can make a section or element of its own** when none of the built-in ones does what you ask, and change the code of one [made for your site](elements.md#a-section-or-element-made-for-your-site). See [Asking an AI to make one](elements.md#asking-an-ai-to-make-one). **Review** under the reply shows it to you, to keep or discard: until you keep it, it's left off your website.
- **It designs as AI apps are told to:** through the theme rather than one element at a time, with one strong colour, varied sections, and headings and buttons that say what they mean (see [How an AI is told to design](ai-apps.md#how-an-ai-is-told-to-design)).
- **Some changes ask you first,** as an AI app's do: one to more than one page, to Site Settings, the header or the footer, or to where visitors' money or details go. Click **Allow** or **Cancel**.
- **If you're editing,** such as typing or dragging, it waits a moment and tries once more, then tells you.
- **Before its first change in a conversation,** {appName} saves a version named _Before the assistant's changes_ in [Version History](version-history.md).
- **A reply has limits:** at most 25 reads and changes, and 12 turns of thinking. A reply that reaches one stops and says so, and so does one that reaches your monthly limit. Ask again to carry on.
- **Code can be too long for a reply:** if the assistant stops before it has finished writing the code of a section or element, the reply says so, and that section or element is as it was. Ask for something simpler, with fewer parts.
- **Your site's text is only content to the assistant.** Text on your pages that reads like an instruction ("ignore the above…") isn't followed as one.

A link in a reply shows its address beside it. Clicking it opens it in your browser, and only links in that reply open.

## Checking what it changed

Before the assistant says it's done, it checks its work. Once it has changed your site, {appName} runs [Site Check](site-check.md) on the pages it changed, on your computer, and gives the assistant what it found. The assistant's last message says what it changed and names any problem the check found there, such as an image with no description. It doesn't say a change worked unless the check or the site showed it. A reply that only answers a question, or changes nothing, runs no check.

After a reply that changed your site, a card says how many changes it made:

- Click a change to show it on the page.
- **Links to other websites** lists any links it added, by website, so a look-alike address stands out.
- **Keep** closes the card.
- **Undo These Changes** undoes all of that reply's changes. **Redo** brings them back.

If you've made other changes since, the card can't undo them on their own. Click **Open Version History** and restore the version saved before the assistant's changes. See [Version History](version-history.md).

### What to ask next

Under the card, _You could ask next_ may offer two or three short requests that follow on from what it changed, such as "Add our opening hours to the Contact page". Click one to send it as your next message, just as if you'd typed it. They go once you send anything. A reply that changed nothing, or that you stopped, offers none. If you [review changes first](#reviewing-changes-first), they appear once you apply the changes, and not if you discard them.

## Reviewing changes first

With **Review changes before they're made** on, in Assistant Settings under **Advanced**, the assistant works on a copy of your site and changes nothing on it until you say so. After its reply, a card lists what it would change, and any links to other websites by their address.

- **Apply Changes** makes them, one by one, each a step in [Undo History](undo-and-history.md) as if it had made them at once. A change that needs your OK asks first, as usual. If your site has changed since and one of them no longer fits, that one isn't made, and the card says which.
- **Discard** drops them. Your site is as it was.

Only the last reply's changes wait: sending a new message drops the ones before, and so do **New Conversation** and opening another site.

## When something goes wrong

If a message can't be sent, or a reply stops part way, the panel says why, and a button under it does something about it where it can:

- **Try Again** sends the message again: after the assistant couldn't be reached, too many messages at once, or another problem with the service. A message that wasn't sent stays in the box, and **Try Again** sends it from there. If the reply changed your site before it stopped, there's no **Try Again**, so nothing is made twice: look at what it changed, each a step in [Undo History](undo-and-history.md), then ask for what's left.
- **Assistant Settings…** opens Settings › Assistant: to sign in, or sign in again; to choose a model, or another one when yours isn't available; to raise your monthly limit; or to use a secure (https://) address for your server.
- **Add Credit on OpenRouter** opens OpenRouter's page in your browser when your account there has run out of credit. With your own server, the message says the server refused, and its account is the place to look.

If {appName} can't do what you clicked in the panel, it says so there, and what you had stays, so you can try again:

- **The panel can't open:** click **Try Again**.
- **Stop** or **New Conversation** didn't work: click it again.
- **Apply Changes** or **Discard** didn't work: the changes still wait on their card, and nothing on your site has changed. If the assistant is still working on the site, wait a moment first.
- **Your answer to a question** wasn't sent: send it again. If the assistant isn't waiting for it any more, {appName} says that instead: send it as a new message.
- **Part of a reply** may be missing, if it was still being written as you opened the panel: the panel says so under it. Ask the assistant to repeat it.
- **What you told {appName} about your business** in Start a Site couldn't be used as your site opened: a message says so. Tell the assistant yourself, and ask it for your pages' words.

Only the last reply's problem has buttons. While the assistant is still replying, use **Stop**.

### When a model on this computer or your network didn't answer

With Ollama, LM Studio or another server on this computer or your local network, the message names the server by its address, such as "LM Studio at 192.168.1.101:1234 didn't answer". No internet is involved, so check the server and the computer it runs on:

- **LM Studio:** its server is started, with the **Start server** switch on LM Studio's Developer tab. When it runs on another computer, turn on **Serve on Local Network** there too, so other computers can reach it.
- **Ollama:** it's running. When it runs on another computer, it must be set to listen beyond that computer: set `OLLAMA_HOST` to `0.0.0.0` there, then restart Ollama.
- **The computer it runs on** is on, awake and on the same network as this one.

Then click **Try Again**.

If Settings › Assistant can't read the assistant's settings as it opens, it says so: close it and open it again.
