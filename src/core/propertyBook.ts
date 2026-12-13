// The property book: Confluence pages people read and edit, with the same facts in a content property the Rovo
// agent reads. Types and constants shared by the service, the UI and the agent. Pure TypeScript, no Forge imports.
import type { PropertyKind } from './property';

export const BOOK_PROPERTY_KEY = 'smartsnagfix.property';
export const BOOK_LABEL = 'smartsnagfix-property-book';

export type IndexFacts = { v: 1; kind: 'index'; property: string; propertyKind: PropertyKind; buildings: number; units: number; unitTypes: string[] };
export type BuildingFacts = { v: 1; kind: 'building'; property: string; buildingId: string; name: string; floors: number; unitsPerFloor: number; units: number; unitTypes: string[]; projectKey?: string; projectUrl?: string };
export type UnitTypeFacts = { v: 1; kind: 'unitType'; property: string; typeId: string; label: string; rooms: string[]; placed: string[]; drawing: boolean; units: number; updatedAt: string; updatedBy?: string };
export type BookFacts = IndexFacts | BuildingFacts | UnitTypeFacts;

/** key: 'index', the building id, or the typeId. */
export type BookPage = { pageId: string; title: string; url: string; kind: BookFacts['kind']; key: string };
export type BookChange = { kind: 'add' | 'remove'; room: string };
export type BookPageChanges = { pageId: string; title: string; url: string; version: number; typeId: string; changes: BookChange[]; problems: string[] };
export type BookAnswer = { found: boolean; answer: string; citations: { title: string; url: string; version: number }[]; pendingEdits: { title: string; changes: BookChange[] }[]; hidden: number };
