// The contract between the build-time screens and the island that runs them.

/** Which bottom tab a screen belongs to (the app lights that tab). 'csp': Caspar's own page. */
export type TabKey = 'ops' | 'cli' | 'proj' | 'csp' | '';

/** One screen, as the app's screen functions return it (title, back, actions, bigSub, body). */
export interface Screen {
  title: string;
  /** Header shows Back instead of the logo (and no avatar). */
  back?: boolean;
  /** Header buttons before the bell (HTML). */
  actions?: string;
  /** The line under the big title (HTML, already escaped). */
  bigSub?: string;
  /** false: no big title (the detail screens draw their own hero). */
  big?: false;
  /** Everything under the big title (HTML). */
  body: string;
  tab: TabKey;
  /** Docked at the bottom over the screen (an editor's Total and Save bar). */
  footer?: string;
  /** The bottom tabs are hidden (the editors): the app shows Caspar's round button instead. */
  noTabs?: true;
}

/** A bottom sheet (the app's sheet()/actionSheet()). */
export interface Sheet {
  title: string;
  full?: boolean;
  body: string;
}

/**
 * Screens by key: "name" or "name/id" (the app's routes, e.g. "lead/ld-047"), plus
 * "name?f=<filter>" for each pre-drawn filter of a list (the segs row's buttons).
 */
export type Screens = Record<string, Screen>;
export type Sheets = Record<string, Sheet>;

export interface ScreenGroup {
  screens: Screens;
  sheets: Sheets;
}
