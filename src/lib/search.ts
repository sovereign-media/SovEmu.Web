// Search across every system: where the pad or keyboard focus goes on the search page. The focus
// is the search field (row FIELD) or a card in one of the rows, a row per system; as on Home,
// each row keeps the column it was last left on.
import { type Focus, moveFocus } from "./home";
import type { NavAction } from "./nav";

export const FIELD = -1;

/** How long typing must pause before the server is asked. */
export const SEARCH_DELAY_MS = 200;

/** The focus in the field, each row starting at its first card. */
export const fieldFocus = (rows: number[]): Focus => ({ row: FIELD, cols: rows.map(() => 0) });

/** The focus after `action`, for rows `rows` long: down from the field enters the first row, up
 *  from the first row leaves it; left and right stay in the row and stop at its ends. */
export function moveSearch(focus: Focus, action: NavAction, rows: number[]): Focus {
  const shapes = rows.map((length) => ({ length }));
  const first = rows.findIndex((n) => n > 0);
  if (first < 0) return fieldFocus(rows);
  if (focus.row === FIELD) return action === "down" ? { ...focus, row: first } : focus;
  if (action === "up" && focus.row <= first) return { ...focus, row: FIELD };
  return moveFocus(focus, action, shapes);
}
