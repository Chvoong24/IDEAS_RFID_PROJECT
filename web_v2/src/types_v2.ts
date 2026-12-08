// Shapes of the data the v2 API sends (GET /api/state). Mirrors apps/api_v2/domain_v2.py build_state().

export type Level = 'equipment' | 'tool' | 'consumable';
export type Kind = 'machine' | 'attachment' | 'counted' | 'set' | 'collection' | 'supply' | 'material';
export type Role = 'student' | 'manager' | 'admin' | 'owner';
export type ViewLevel = 'operational' | 'reported' | 'out_of_service' | 'missing' | 'excess' | 'sufficient' | 'low' | 'out' | 'unknown';
export type AttachStatus = 'present' | 'missing' | 'broken';

export interface Me { email: string | null; name: string | null; role: Role | null; viaPin: boolean | null; initials: string | null; isPodium: boolean; needsId: boolean; canAward: string[] }

export interface Station { id: string; name: string; order: number | null; symbol: string; color: string; bannerColor: string; staffOnly: boolean; general: boolean }
export interface Category { id: string; name: string; order: number; symbol: string; color: string }
export interface Location { id: string; name: string; room: string; description: string; order: number }
export interface Msds { id: string; name: string; manufacturer: string; link: string; file: string; notes: string; url: string }

export interface ItemState {
  status: string; damaged: boolean;
  inService: number | null; inStorage: number | null; missing: number | null; broken: number | null;
  missingPieces: string[]; countedAt: string; countedBy: string;
  attachments: Record<string, AttachStatus>;
}
export interface ItemView { level: ViewLevel; line: string; flags: string[] }

export interface Item {
  id: string; level: Level; kind: Kind; name: string; altNames: string[];
  brand: string; model: string; commonName: string; stationCentered: boolean; currentLocation: string;
  notes?: string; purchaseLink?: string; useLinks: string[];
  levels: { excess: string; sufficient: string; low: string };
  needed: number | null; owned: number | null; pieces: string[];
  materialFamily: string; size: string; expires: string; sort: number; retired: boolean;
  stationIds: string[]; categoryIds: string[]; locationIds: string[]; linkedTo: string[]; safeFor: string[]; msds: string[];
  state: ItemState; view: ItemView;
}

export interface ReportHistory { ts: string; by: string; kind: string; from: string; to: string; text: string }
export interface Report {
  id: string; ref: string; ts: string; type: string; itemId: string | null; stationId: string | null; summary: string;
  status: 'open' | 'in_progress' | 'resolved' | 'wont_fix'; updated: string;
  details?: string; anonymous?: boolean; hasPhoto?: boolean; reporter?: string; reporterId?: string; history?: ReportHistory[];
  stationIds: string[]; flagged: string[]; commonId: string;
}
export interface Note { id: string; target: string; text: string; expires: string; audience: 'everyone' | 'staff'; ts: string; by?: string }
export interface ReportType { label: string; short: string }

export interface Profile {
  email: string; firstName: string; lastName: string; name: string; preferred: string; pronouns: string; affiliation: string;
  classYear: string; standing: string; major: string; coursesTaken: string[]; coursesCurrent: string[]; teaching: string[];
  otherCourses: string; thesis: boolean; department: string; otherEmails: string[]; hideFromBadges: boolean; confirmedFor: string;
  created: string; updated: string; graduated: boolean; studentId?: string;
}
export interface Course { id: string; code: string; name: string }
export interface Semester { id: string; name: string; start: string; end: string }
export interface Badge {
  id: string; name: string; tier: number | null; useAlone: boolean; image: string; description: string; certifies: string[];
  expires: string; order: number; stationIds: string[]; itemIds: string[]; requires: string[];
}
export interface MyAward { id: string; badgeId: string; awarded: string; byName: string; expires: string; status: 'active' | 'expired' | 'revoked' | 'renewed' }
export interface Award extends MyAward { email: string; by: string; note: string }
export interface CommonReport { id: string; label: string; hint: string; on: 'machine' | 'station'; stationId: string | null; itemIds: string[]; order: number }
export interface ScheduleRow { id: string; day: string; hours: string; notes: string; order: number }
export interface Workshop { id: string; name: string; link: string; eventType?: string; stationId: string | null; leadsTo: string | null; requires: string | null; description: string; itemIds: string[] }
export interface Session { id: string; workshopId: string; start: string; end: string; booked: number; limit: number }
export interface Calendly { on: boolean; sessions: Session[]; error: string; workshops: Workshop[] }
export interface MaintTask { id: string; task: string; stationId: string | null; frequency: string; assignedTo: string[]; instructions: string; itemIds: string[] }
export interface MaintLog { id: string; ts: string; taskId: string; itemId: string; initials: string; email: string; notes: string; status: 'done' | 'undone'; updatedBy: string }
export interface Maintenance { tasks: MaintTask[]; log: MaintLog[]; assign: Record<string, string[]>; staff: { email: string; name: string; initials: string }[] }
export interface Person extends Partial<Profile> {
  email: string; name: string; awards: Award[]; noProfile?: boolean; staffRole?: string; visits?: number; lastSeen?: string;
  card?: boolean; cardLast4?: string; sameName?: string[];
}

export interface State {
  me: Me; stations: Station[]; categories: Category[]; locations: Location[]; items: Item[];
  reports: Report[]; notes: Note[]; msds: Msds[]; photos: Record<string, string>;
  reportTypes: Record<string, ReportType>; typesFor: Record<string, string[]>;
  publicClosedDays: number; googleClientId: string; devLogin: boolean;
  profile: Profile | null; sameName: { name: string; email: string }[]; courses: Course[]; semesters: Semester[];
  badges: Badge[]; myAwards: MyAward[]; badgeHolders: Record<string, { count: number; names: string[] }>;
  commonReports: CommonReport[]; schedule: ScheduleRow[]; calendly: Calendly | null; maintenance: Maintenance | null;
  settings: { expiryWarnDays: number; mailOn: boolean; incidentEmail: string };
}
