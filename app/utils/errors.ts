/**
 * Errors from the gateway, in words. The codes are texecom-service's (internal/api/errors.go
 * lists them): keep a message here for each. A screen can say something more particular for a
 * code (what a wrong code lacks for that action, say) by passing its own words for it.
 */

export class ApiError extends Error {
  constructor(public status: number, message: string, public data: Record<string, unknown> = {}) {
    super(message)
  }
}

export const ERROR_MESSAGES: Record<string, string> = {
  udl_busy: 'The panel isn\'t letting us in just now (someone used a keypad). Try again in a minute.',
  udl_refused: 'The panel refused the alarm service\'s login. Check its UDL password.',
  busy: 'The panel is busy with something else from the app. Try again in a moment.',
  wrong_code: 'That code isn\'t accepted for this.',
  locked_out: 'Too many wrong codes. Wait, then try again, or use a keypad.',
  refused: 'The panel refused.',
  not_unset: 'Every area must be disarmed first.',
  not_set: 'The area is already disarmed.',
  zones_open: 'Some zones are open.',
  reset_required: 'The area needs an engineer reset first: an engineer code or the anti-code at a keypad.',
  not_resettable: 'There\'s nothing to reset, or the area is still set.',
  engineer_reset: 'Only an engineer code, or the anti-code, at a keypad can reset this area.',
  no_area: 'There\'s no such area.',
  not_omittable: 'This zone can\'t be omitted: it hasn\'t the Omittable attribute.',
  already_omitted: 'It\'s already omitted.',
  not_omitted: 'It isn\'t omitted.',
  not_confirmed: 'The panel took the request, but didn\'t show the change. Check the keypad.',
  not_mapped: 'Where the panel keeps this isn\'t known yet.',
  time_arming: 'That control timer arms or disarms an area. Switch it at a keypad.',
  changed_since: 'The panel has changed since then, so it isn\'t undone.',
  secret: 'The code before this change wasn\'t kept, so it can\'t be undone. Set the code again.',
  not_sent: 'That change never reached the panel, so there\'s nothing to undo.',
  in_use: 'That code can\'t be used: it\'s another user\'s, or one starts with the other. Pick another.',
  protected_user: 'The engineer and master codes are only changed at a keypad.',
  running: 'A test is already running. Stop it first.',
  not_running: 'No test is running.',
  not_started: 'The keypad didn\'t show what was expected, so the test wasn\'t started.',
  confirm_risk: 'This includes a risky setting. Tick that you understand the risk, then send again.',
  snapshot_due: 'Someone changed settings at a keypad, and the app hasn\'t read them yet. Try again in a minute.',
  // The alarm service checks your Home Assistant sign-in itself before every change.
  signin_required: 'Home Assistant didn\'t accept your sign-in. Sign in again.',
  not_admin: 'Only Home Assistant admins can change the alarm. Sign in with an admin account.',
  not_allowed: 'Your Home Assistant user isn\'t one of those allowed to change the alarm.',
  signin_paused: 'The alarm service has paused sign-in checks after several sign-ins were refused. Try again later.',
  signin_unavailable: 'The alarm service couldn\'t check your sign-in with Home Assistant. Try again in a moment.',
}

/** The gateway's code for an error ("wrong_code", say), if it has one. */
export function errorCode(err: unknown): string | undefined {
  return err instanceof ApiError && typeof err.data.code === 'string'
    ? err.data.code
    : undefined
}

/** An error in words: the screen's own for its code, else the usual one, else what came back. */
export function explainError(err: unknown, own: Record<string, string> = {}): string {
  const code = errorCode(err)
  if (!code && err instanceof ApiError && !err.status)
    return 'No reply from the alarm service. Check the connection.'
  if (!code && err instanceof ApiError && (err.status === 502 || err.status === 504))
    return 'Couldn’t reach the alarm service. Check the connection and try again.'
  let message = (code && (own[code] ?? ERROR_MESSAGES[code])) || (err as Error)?.message || String(err)
  const busyWith = err instanceof ApiError
    ? err.data.busy_with
    : undefined
  if (code === 'busy' && !own.busy && typeof busyWith === 'string' && busyWith)
    message = `The app is busy ${busyWith} just now. Try again in a moment.`
  const left = err instanceof ApiError
    ? err.data.tries_left
    : undefined
  if (code === 'wrong_code' && typeof left === 'number' && left > 0 && left <= 2) {
    message += ` ${left} more wrong ${left === 1
      ? 'code locks'
      : 'codes lock'} codes out for a while.`
  }
  return message
}
