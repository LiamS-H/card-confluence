import { Channel } from '@repo/ts-utils/browser/channel';
import type {
	QueryWorkerEvent,
	QueryWorkerRequest,
	QueryWorkerResponse
} from '$lib/card-confluence/query-worker/queries';

export const QueryReqChannel = new Channel<QueryWorkerRequest>('cc-query-req');
export const QueryResChannel = new Channel<QueryWorkerResponse>('cc-query-res');
export const QueryEventsChannel = new Channel<QueryWorkerEvent>('cc-client-event');
