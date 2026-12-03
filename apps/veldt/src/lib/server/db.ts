import { DATABASE_URL } from '$env/static/private';
import { createDb } from '@veldt/schema';

export const db = createDb(DATABASE_URL);
