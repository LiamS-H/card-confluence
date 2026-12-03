import { ExternalTokenizer } from '@lezer/lr';
import { QueryContent } from './parser.terms';

export const scanQueryContent = new ExternalTokenizer((input) => {
	let len = 0;
	let hasNonSpace = false;
	let inQuote = false;
	while (input.next != 93 && input.next != -1) {
		// 93 is ']', 35 is '#', 34 is '"', 92 is '\\'
		if (!inQuote && input.next == 35) {
			break;
		}
		if (input.next == 92 && inQuote) {
			hasNonSpace = true;
			input.advance();
			len++;
			if (input.next != -1) {
				input.advance();
				len++;
			}
			continue;
		}
		if (input.next == 34) {
			inQuote = !inQuote;
		}
		if (input.next != 32 && input.next != 9 && input.next != 10 && input.next != 13) {
			hasNonSpace = true;
		}
		input.advance();
		len++;
	}
	if (len > 0 && hasNonSpace) {
		input.acceptToken(QueryContent);
	}
});
