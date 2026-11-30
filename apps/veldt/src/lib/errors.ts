export type FetchError =
	| {
			type: 'fetch_error';
			status_code: number;
			message: string;
	  }
	| {
			type: 'no_internet_error';
			message: string;
	  };

export interface JSONError {
	type: 'json_error';
	message: string;
}

export type OPFSError = OPFSGeneric | OPFSNotFound;

export interface OPFSGeneric {
	type: 'opfs_error';
	message: string;
}

export interface OPFSNotFound {
	type: 'opfs_not_found';
	message: string;
}
