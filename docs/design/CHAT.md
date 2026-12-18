# LumiGap Chat Design

## Modern Hybrid Messaging

LumiGap uses soft message bubbles, distinct conversation and composer surfaces, and clear alignment for academic collaboration. [Control UI — Team Chat](references/control-ui-team-chat/README.md) remains the reference for typography, conversation controls, message actions, and composer quality. The [Project Workspace design](PROJECT.md) defines the surrounding Linear-inspired navigation and chrome.

Team Chat, Student-to-Mentor Chat, Mentor Project Chat, Mentor Inbox, Quick Chat, and paper screening discussions share [ProjectChatMessage and ProjectChatComposer](../../apps/web/src/features/projects/components/project-chat-primitives.tsx). Quick Chat uses the same conversation components in a compact dock. The private Research AI Assistant shares the composer and scroll controls and uses its own answer renderer.

## Human messages

- The current actor's messages sit on the right in a soft primary tint. Display a compact timestamp at the start of a group.
- Other participants' messages sit on the left with a neutral bubble, avatar, display name, and timestamp at the group start. Identify the mentor in the sender line where relevant.
- Continue a group when adjacent messages come from the same actor on the same local calendar day and are less than five minutes apart. Replies, references, removals, and legacy responses receive their own context. Retain a semantic timestamp and accessible sender information on continuations.
- Bubbles size to their content up to about 80% of the conversation width. Use 14px to 15px body text, 1.55 line height, a 14px radius, and wrapping for long unbroken text. Date dividers stay inside the reading column.
- Keep ordinary delivery and read receipts out of the feed. Preserve read and unread tracking, pending feedback, removed-message placeholders, and failed-send recovery with the original draft.
- Reveal actions beside the bubble on hover or keyboard focus. Touch and narrow panes retain the message menu with supported actions. Keep Reply, Copy, Save research decision, and authorized Delete where the conversation supports them.

## Floating composer

The composer has a single raised card surface around the reply or reference preview, borderless multiline textarea, and a compact toolbar with Send. The shell uses a neutral border, a subtle resting shadow, and a primary focus ring on focus within. Soft hover and press transitions respect reduced motion.

The textarea grows with its contents and scrolls locally beyond its height cap. The send button shows a neutral disabled state for an invalid draft. Keep keyboard focus visible, respect Enter and Shift+Enter behavior, and preserve IME composition, character limits, draft recovery, and idempotent retries. Touch keyboards can insert a newline with Enter.

Research reference cards retain the resource icon, title, available metadata, and existing navigation action. Resolve references using the conversation's access scope and show an unavailable state when permissions change.

## Reading and scrolling

- The transcript and composer share a centered column of up to 1080px for human chat. Mobile and Quick Chat fill the available pane with compact padding.
- Use theme tokens for the conversation canvas, incoming surface, outgoing tint, and text. Keep text at full foreground contrast in either theme and distinguish previews and reference cards with neutral surfaces.
- Keep the conversation header and composer accessible while the history scrolls. Preserve the reader's position during incoming messages, history pagination, and growing drafts. Center the jump-to-latest control above the composer.
- Mentor Inbox uses the same thread renderer inside its existing responsive conversation pane. Keep the selected thread's draft and reply context while resizing or toggling navigation.

## Research AI Assistant

Use an 860px reading column for the privacy notice, source controls, transcript, error status, and composer. Show user turns as right-aligned soft bubbles and answers as broad neutral surfaces with readable Markdown. Tables and preformatted code scroll locally when wider than the answer. Keep citations, source selection, private conversation scope, streaming, and retry behavior.

## Verification

Exercise desktop and mobile, light and dark, compact and expanded navigation, empty and long transcripts, group boundaries, reply and reference previews, failure recovery, and composer focus and growth. Verify first and last message controls are reachable and long content stays within its pane. Check that chat APIs, access rules, and per-relationship conversation identity remain intact.
