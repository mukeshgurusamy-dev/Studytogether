import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export interface PrivateNoteRecord {
  id: string;
  roomId: string;
  docId: string;
  page: number;
  text: string;
  strokesJson: string;
  updatedAt: number;
}

export interface PendingDraftRecord {
  id?: number;
  roomId: string;
  kind: 'question' | 'revoked_op';
  payloadJson: string;
  createdAt: number;
}

interface StudyDbSchema extends DBSchema {
  'private-notes': {
    key: string;
    value: PrivateNoteRecord;
    indexes: { 'by-room': string };
  };
  'pending-drafts': {
    key: number;
    value: PendingDraftRecord;
    indexes: { 'by-room': string };
  };
}

let dbPromise: Promise<IDBPDatabase<StudyDbSchema>> | null = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB<StudyDbSchema>('studytogether-local', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('private-notes')) {
          const notes = db.createObjectStore('private-notes', { keyPath: 'id' });
          notes.createIndex('by-room', 'roomId');
        }
        if (!db.objectStoreNames.contains('pending-drafts')) {
          const drafts = db.createObjectStore('pending-drafts', {
            keyPath: 'id',
            autoIncrement: true,
          });
          drafts.createIndex('by-room', 'roomId');
        }
      },
    });
  }
  return dbPromise;
}

export async function savePrivateNote(note: PrivateNoteRecord): Promise<void> {
  const db = await getDb();
  await db.put('private-notes', note);
}

export async function getPrivateNotesForRoom(roomId: string): Promise<PrivateNoteRecord[]> {
  const db = await getDb();
  return db.getAllFromIndex('private-notes', 'by-room', roomId);
}

export async function enqueuePendingDraft(draft: Omit<PendingDraftRecord, 'id'>): Promise<number> {
  const db = await getDb();
  return db.add('pending-drafts', draft);
}

export async function getPendingDrafts(roomId: string): Promise<PendingDraftRecord[]> {
  const db = await getDb();
  return db.getAllFromIndex('pending-drafts', 'by-room', roomId);
}

export async function removePendingDraft(id: number): Promise<void> {
  const db = await getDb();
  await db.delete('pending-drafts', id);
}
