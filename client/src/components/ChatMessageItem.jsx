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
export function ChatMessageItem({ message, isOwn = false }) {
  const timeLabel = formatTime(message?.createdAt);

  return (
    <article
      className={`rounded-xl px-3.5 py-2.5 text-sm shadow-sm ${
        isOwn
          ? 'bg-lavender text-charcoal ml-6'
          : 'bg-charcoal text-white mr-6'
      }`}
    >
      <header className="flex items-baseline justify-between gap-2">
        <span className={`font-bold ${isOwn ? 'text-charcoal' : 'text-lemon'}`}>
          {String(message?.userName ?? 'Fan')}
        </span>
        {timeLabel && (
          <time
            className={`text-xs ${isOwn ? 'text-charcoal/80' : 'text-white/70'}`}
            dateTime={String(message.createdAt)}
          >
            {timeLabel}
          </time>
        )}
      </header>
      <p className="mt-1 break-words whitespace-pre-wrap">
        {String(message?.text ?? '')}
      </p>
    </article>
  );
}
