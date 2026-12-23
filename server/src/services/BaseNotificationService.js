/**
 * Escapes untrusted text before interpolating it into HTML templates (e.g. alert emails).
 */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Abstract base class for match alert notification channels (Email, Web Push, etc.).
 * Enforces a common polymorphic interface and centralizes wicket payload formatting.
 */
export class BaseNotificationService {
  get enabled() {
    return false;
  }

  formatWicketDetails({ matchId, ball, scorecard }) {
    const batterOut = ball?.wicket?.batterOut || ball?.batter || 'Batter';
    const kind = ball?.wicket?.kind || 'out';
    const bowler = ball?.bowler || 'Bowler';
    const scorePart = scorecard
      ? `${scorecard.runs}/${scorecard.wickets} (${scorecard.overs} ov)`
      : '';
    return {
      matchId,
      batterOut,
      kind,
      bowler,
      scorePart,
      title: `WICKET! ${batterOut} (${kind})`,
      body: `${bowler} strikes! ${scorePart || 'Live'}`.trim(),
    };
  }

  async notifyWicket() {
    throw new Error(`${this.constructor.name} must implement notifyWicket()`);
  }
}
