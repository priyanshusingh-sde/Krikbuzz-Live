import { memo } from 'react';

function formatTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * Renders a fan chat message safely as plain JSX text nodes.
 * Never uses dangerouslySetInnerHTML so untrusted chat content cannot inject HTML/JS.
 */
export const ChatMessageItem = memo(function ChatMessageItem({ message, isOwn = false }) {
  const timeLabel = formatTime(message?.createdAt);

  return (
    <article
      className={`rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
        isOwn
          ? 'ml-6 bg-lavender text-charcoal'
          : 'mr-6 bg-canvas text-charcoal border border-charcoal/5'
      }`}
    >
      <header className="flex items-baseline justify-between gap-2">
        <span className="font-extrabold text-charcoal">
          {String(message?.userName ?? 'Fan')}
        </span>
        {timeLabel && (
          <time
            className="text-[11px] font-medium text-charcoal/60"
            dateTime={String(message.createdAt)}
          >
            {timeLabel}
          </time>
        )}
      </header>
      <p className="mt-0.5 break-words whitespace-pre-wrap text-charcoal/90">
        {String(message?.text ?? '')}
      </p>
    </article>
  );
});
