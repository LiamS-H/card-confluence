export interface BaseError<TType extends string> {
	readonly type: TType;
	readonly message: string;
	readonly cause: unknown | 'unknown';
}

export type OPFSGeneric = BaseError<'opfs_error'>;
export type OPFSNotFound = BaseError<'opfs_not_found'> & { readonly path: string };
export type OPFSLocked = BaseError<'opfs_not_found'> & { readonly path: string };
export type OPFSError = OPFSNotFound | OPFSGeneric | OPFSLocked;

export type JSONSchemaError = BaseError<'json_schema'> & { readonly errors: string[] };
export type JSONError = BaseError<'json_malformed'> | JSONSchemaError;

export type FetchError =
	| (BaseError<'fetch_error'> & {
			status_code: number;
	  })
	| BaseError<'no_internet_error'>;
