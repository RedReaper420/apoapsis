
import prng from "../utils/prng.js";

function generateRawName() {
	const initials = [
		"pr", "pr", "tr", "tr", "tr", "tr", "cr", "cr", "cr",
		"br", "br", "dr", "dr", "dr", "gr",
		"pl", "pl", "cl", "cl", "cl", "bl", "bl", "gl",
		"fr", "fl", "sp", "sc", "spr", "scr",
		"st", "st",
		"str", "spl",
		"th", "ch",
		"r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r",
		"s", "s", "s", "s", "s", "s", "s", "s", "s",
		"t", "t", "t", "t", "t", "t", "t", "t", "t", "t",
		"n", "n", "n", "n", "n", "n", "n",
		"c", "c", "c", "c", "c", "c", "c",
		"m", "m", "m", "m", "m", "m",
		"d", "d", "d", "d", "d",
		"l", "l", "l", "l",
		"p", "p", "p", "p",
		"b", "b", "b", "b",
		"v", "v", "v", "v",
		"f", "f",
		"g", "g",
		"h", "h",
		"j", "j", "j", "z",
		"qu", "qu", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "",
	];
	const initials2 = [
		"pr", "pr", "tr", "tr", "tr", "tr", "cr", "cr", "cr",
		"br", "br", "dr", "dr", "dr", "gr",
		"pl", "pl", "cl", "cl", "cl", "bl", "bl", "gl",
		"fr", "fl", "sp", "sc", "spr", "scr",
		"st", "st",
		"str", "spl",
		"th", "ch",
		"r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r",
		"s", "s", "s", "s", "s", "s", "s", "s", "s",
		"t", "t", "t", "t", "t", "t", "t", "t", "t", "t",
		"n", "n", "n", "n", "n", "n", "n",
		"c", "c", "c", "c", "c", "c", "c",
		"m", "m", "m", "m", "m", "m",
		"d", "d", "d", "d", "d",
		"l", "l", "l", "l",
		"p", "p", "p", "p",
		"b", "b", "b", "b",
		"v", "v", "v", "v",
		"f", "f",
		"g", "g",
		"h", "h",
		"j", "j", "j", "z",
		"qu", "qu"
	];

	const midword = [
		"ll", "rr", "ss", "ll", "rr", "ss", "ll", "rr", "ss", "ll", "rr", "ss", "ll", "rr", "ss", "ll", "rr", "ss", "ll", "rr", "ss", "ll", "rr", "ss", "ll", "rr", "ss", "ll", "rr", "ss", "ll", "rr", "ss", "ll", "rr", "ss", "ll", "rr", "ss", "ll", "rr", "ss", "ll", "rr", "ss", "ll", "rr", "ss", "ll", "rr", "ss", "ll", "rr", "ss", "ll", "rr", "ss", "ll", "rr", "ss",
		"pr", "pr", "tr", "tr", "tr", "tr", "cr", "cr", "cr",
		"br", "br", "dr", "dr", "dr", "gr",
		"pl", "pl", "cl", "cl", "cl", "bl", "bl", "gl",
		"fr", "fl", "sp", "sc", "spr", "scr",
		"st", "st",
		"str", "spl",
		"th", "ch",
		"r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r",
		"s", "s", "s", "s", "s", "s", "s", "s", "s",
		"t", "t", "t", "t", "t", "t", "t", "t", "t", "t",
		"n", "n", "n", "n", "n", "n", "n",
		"c", "c", "c", "c", "c", "c", "c",
		"m", "m", "m", "m", "m", "m",
		"d", "d", "d", "d", "d",
		"l", "l", "l", "l",
		"p", "p", "p", "p",
		"b", "b", "b", "b",
		"v", "v", "v", "v",
		"f", "f",
		"g", "g",
		"h", "h",
		"j", "j", "j",
		"r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r",
		"s", "s", "s", "s", "s", "s", "s", "s", "s",
		"t", "t", "t", "t", "t", "t", "t", "t", "t", "t",
		"n", "n", "n", "n", "n", "n", "n",
		"c", "c", "c", "c", "c", "c", "c",
		"m", "m", "m", "m", "m", "m",
		"d", "d", "d", "d", "d",
		"l", "l", "l", "l",
		"p", "p", "p", "p",
		"b", "b", "b", "b",
		"v", "v", "v", "v",
		"f", "f",
		"g", "g",
		"h", "h",
		"j", "j", "j",
		"r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r",
		"s", "s", "s", "s", "s", "s", "s", "s", "s",
		"t", "t", "t", "t", "t", "t", "t", "t", "t", "t",
		"n", "n", "n", "n", "n", "n", "n",
		"c", "c", "c", "c", "c", "c", "c",
		"m", "m", "m", "m", "m", "m",
		"d", "d", "d", "d", "d",
		"l", "l", "l", "l",
		"p", "p", "p", "p",
		"b", "b", "b", "b",
		"v", "v", "v", "v",
		"f", "f",
		"g", "g",
		"h", "h",
		"j", "j", "j", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r",
		"s", "s", "s", "s", "s", "s", "s", "s", "s",
		"t", "t", "t", "t", "t", "t", "t", "t", "t", "t",
		"n", "n", "n", "n", "n", "n", "n",
		"c", "c", "c", "c", "c", "c", "c",
		"m", "m", "m", "m", "m", "m",
		"d", "d", "d", "d", "d",
		"l", "l", "l", "l",
		"p", "p", "p", "p",
		"b", "b", "b", "b",
		"v", "v", "v", "v",
		"f", "f",
		"g", "g",
		"h", "h",
		"j", "j", "j", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r",
		"s", "s", "s", "s", "s", "s", "s", "s", "s",
		"t", "t", "t", "t", "t", "t", "t", "t", "t", "t",
		"n", "n", "n", "n", "n", "n", "n",
		"c", "c", "c", "c", "c", "c", "c",
		"m", "m", "m", "m", "m", "m",
		"d", "d", "d", "d", "d",
		"l", "l", "l", "l",
		"p", "p", "p", "p",
		"b", "b", "b", "b",
		"v", "v", "v", "v",
		"f", "f",
		"g", "g",
		"h", "h",
		"j", "j", "j", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r",
		"s", "s", "s", "s", "s", "s", "s", "s", "s",
		"t", "t", "t", "t", "t", "t", "t", "t", "t", "t",
		"n", "n", "n", "n", "n", "n", "n",
		"c", "c", "c", "c", "c", "c", "c",
		"m", "m", "m", "m", "m", "m",
		"d", "d", "d", "d", "d",
		"l", "l", "l", "l",
		"p", "p", "p", "p",
		"b", "b", "b", "b",
		"v", "v", "v", "v",
		"f", "f",
		"g", "g",
		"h", "h",
		"j", "j", "j", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r",
		"s", "s", "s", "s", "s", "s", "s", "s", "s",
		"t", "t", "t", "t", "t", "t", "t", "t", "t", "t",
		"n", "n", "n", "n", "n", "n", "n",
		"c", "c", "c", "c", "c", "c", "c",
		"m", "m", "m", "m", "m", "m",
		"d", "d", "d", "d", "d",
		"l", "l", "l", "l",
		"p", "p", "p", "p",
		"b", "b", "b", "b",
		"v", "v", "v", "v",
		"f", "f",
		"g", "g",
		"h", "h",
		"j", "j", "j",
		"mpr", "ntr", "ncr", "mbr", "ndr",
		"ngr", "mpl", "ncl", "mbl", "ngl",
		"nsp", "nst", "nsc", "nspr", "nstr", "nscr",
		"ns", "ns", "ns", "ns", "nt", "nt", "nt", "nt", "nc", "nc", "nc",
		"nd", "nd", "mp", "mp", "mb", "ng",
		"rpl", "rcl", "rbl", "rgl",
		"rs", "rs", "rs", "rs",
		"rt", "rt", "rt", "rt",
		"rn", "rn", "rn", "rn",
		"rc", "rc", "rc",
		"rm", "rm", "rm",
		"rd", "rd", "rd",
		"rp", "rp", "rb", "rb", "rg", "rg", "rs", "rs", "rs", "rs",
		"rt", "rt", "rt", "rt",
		"rn", "rn", "rn", "rn",
		"rc", "rc", "rc",
		"rm", "rm", "rm",
		"rd", "rd", "rd",
		"rp", "rp", "rb", "rb", "rg", "rg",
		"lpr", "lpr",
		"ltr", "ltr", "ltr",
		"lcr", "lcr", "lcr",
		"lbr", "lbr", "ldr", "lgr",
		"ls", "ls", "ls", "ls",
		"lt", "lt", "rt", "lt",
		"lc", "lc", "lc",
		"lm", "lm", "lm",
		"ld", "ld", "ld",
		"lp", "lp", "ln", "ln", "lb", "lb", "lg", "lg",
		"sm", "sm", "sm",
		"ps", "ps", "ps",
		"pt", "pt", "pt", "ls", "ls", "ls", "ls",
		"lt", "lt", "rt", "lt",
		"lc", "lc", "lc",
		"lm", "lm", "lm",
		"ld", "ld", "ld",
		"lp", "lp", "ln", "ln", "lb", "lb", "lg", "lg",
		"sm", "sm", "sm",
		"ps", "ps", "ps",
		"pt", "pt", "pt",
		"x", "x", "x",
		"ct", "ct", "ct",
		"bs", "bs", "bs", "bs",
		"ngu", "ngu",
		"qu", "qu", "z", "z",
	];

	const finals = [
		"r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r", "r",
		"s", "s", "s", "s", "s", "s", "s", "s", "s",
		"t", "t", "t", "t", "t", "t", "t", "t", "t", "t",
		"n", "n", "n", "n", "n", "n", "n",
		"m", "m", "m", "m", "m", "m", "m", "m", "m",
		"d", "d", "d", "d", "d",
		"l", "l", "l", "l", "ter", "cus", "nus", "ne", "ter", "cus", "nus", "ter", "cus", "nus", "ter", "cus", "nus", "ter", "cus", "nus", "ma", "ne", "ne", "ne", "ne", "ry", "ny", "ny", "ry", "ter", "cus", "nus", "ne", "ter", "cus", "nus", "ter", "cus", "nus", "ter", "cus", "nus", "ter", "cus", "nus", "ma", "ne", "ne", "ne", "ne", "ry", "ny", "ny", "ry", "rn", "rn", "rn", "rn", "nt", "nt", "nt", "pa", "pa", "ta", "ta", "ca", "ca", "to", "to", "to", "to", "to", "to", "ron", "ron", "ron", "ron", "rum", "rum",
		"ps", "x", "ms", "ns", "ls", "rs", "lt", "nt", "rt", "st", "nx", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""
	];
	const finals2 = [
		"ter", "cus", "nus", "ne", "ter", "cus", "nus", "ter", "cus", "nus", "ter", "cus", "nus", "ter", "cus", "nus", "ma", "ne", "ne", "ne", "ne", "ry", "ny", "ny", "ry", "ter", "cus", "nus", "ne", "ter", "cus", "nus", "ter", "cus", "nus", "ter", "cus", "nus", "ter", "cus", "nus", "ma", "ne", "ne", "ne", "ne", "ry", "ny", "ny", "ry", "rn", "rn", "rn", "rn", "nt", "nt", "nt", "pa", "pa", "ta", "ta", "ca", "ca", "to", "to", "to", "to", "to", "to", "ron", "ron", "ron", "ron", "rum", "rum",
		"ps", "x", "ms", "ns", "ls", "rs", "lt", "nt", "rt", "st", "nx", "ps", "x", "ms", "ns", "ls", "rs", "lt", "nt", "rt", "st", "nx", "ps", "x", "ms", "ns", "ls", "rs", "lt", "nt", "rt", "st", "nx",
	];

	const vowels = [
		"e", "e", "e", "i", "i", "i", "a", "a", "a", "u", "u", "o", "o", "e", "e", "e", "i", "i", "i", "a", "a", "a", "u", "u", "o", "o", "e", "e", "e", "i", "i", "i", "a", "a", "a", "u", "u", "o", "o", "e", "e", "e", "i", "i", "i", "a", "a", "a", "u", "u", "o", "o"
	];
	
	let name = "";
	const len = prng() > 0.7 ? 0 : 1;
	if (len == 0) {
		name += initials2[Math.floor(prng() * initials2.length)];
		name += vowels[Math.floor(prng() * vowels.length)];
		name += finals2[Math.floor(prng() * finals2.length)];
	} else {
		name += initials[Math.floor(prng() * initials.length)];
		name += vowels[Math.floor(prng() * vowels.length)];
		name += midword[Math.floor(prng() * midword.length)];
		name += vowels[Math.floor(prng() * vowels.length)];
		name += finals[Math.floor(prng() * finals.length)];
	}
	return name;
}

export function generate() {
	let name = "";
	let attempts = 0;
	const maxAttempts = 100;

	do {
		name = generateRawName();
		attempts++;
	} while (/r[aeiouy]r|ji|([a-z]{2,3})\1/i.test(name) && attempts < maxAttempts);
	
	return name.charAt(0).toUpperCase() + name.slice(1);
}
