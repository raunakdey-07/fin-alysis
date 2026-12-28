/**
 * One story, once.
 *
 * Eight publishers can carry the same announcement within an hour. Listed as
 * eight headlines it fills the panel, and the tone then counts one event eight
 * times. So copies are left out, and older stories take their place.
 */

/**
 * Words that say nothing about which story a headline tells: everyday words,
 * and the words most financial headlines use. Taken from the words used in 25
 * or more of SEntFiN's 10,738 headlines (MIT), with calendar and exchange words
 * added and people's names removed. Plurals are listed without their "s".
 */
const EVERYDAY_WORDS = new Set(
  (
    'about above across after again against ahead all also amid among an analysi analyst and announce announced ' +
    'another any appoint appointed approval approve approved apr april are around as asia asset at attractive aug ' +
    'august avoid back bag based be bearish beat been before being below benefit best bet better between big ' +
    'biggest billion bn board booking boost both bourse broker brokerage bse budget bullish business but buy ' +
    'buying buzz by call can cap case cautiou cent central ceo chairman check chief china climb close co ' +
    'commodity companie company competitor concern continue contract corporate correction cos could court cr ' +
    'crore cue currency current cut data day deal debt debut dec december decision decline demand despite detail ' +
    'dip dipan director dividend do domestic down drop drug due during each early earning economic edge either ' +
    'end equitie equity estimate every exit expect expectation expected expert explained export extend eye eyed ' +
    'fall falling fda fear feb february fed federal few fii file firm first fiscal five flat focu fold for ' +
    'foreign forex four free fresh friday from fuel fund further future fy gain generic get give global go going ' +
    'good government govt group growth has have he head help her here high higher highlight hike him his hit hold ' +
    'hope how idea if impact in inc income index india indian inr interest into intraday investment investor is ' +
    'issue it its jan january job join jul july jump jun june just keep key know lakh large latest launch launche ' +
    'launched lead level lift like likely limit limited line listing live long look looking loss losse low lower ' +
    'ltd maintain major make management managing mar march margin market may md meet meeting merger million mixed ' +
    'mn monday money month monthly more most move much mutual my name near nearly net new next nifty no nor norm ' +
    'not notice nov november now nse number oct october of off offer on one only onto open opening or order other ' +
    'out outlook outperform outperformed outperforming over oversea pat pc pct penalty per percent performance ' +
    'pick plan planned play plunge point policy poor portfolio positive post pre pressure price private profit ' +
    'project promoter prospect public push qoq quarter quarterly quit raise rallie rally range rangebound rate ' +
    'rating read reason receive received recommend record red reform remain report reserve result retain return ' +
    'revenue review revival right rise rising risk robust rs run rupee said sale saturday say scrip second secure ' +
    'see seek seen sell selling sensex sentiment sep sept september session set share shareholder she short ' +
    'should show since six slide slip sluggish slump small so soar some soon source space spot stake start state ' +
    'stay steady still stock stop street strong subdued subscribed sunday supply support surge take talk tank ' +
    'target tax technical term than that the their then there these they thi thin those three through thursday ' +
    'till time to today tomorrow too top toward trade trader trading trend trillion tuesday tumble turn turnover ' +
    'two under underperform unlikely until up update upon upside upto usd usfda valuation value very via vs wait ' +
    'was watch we weak wealth wednesday week weekly weigh well were what when where whether which while who whom ' +
    'why widen will win with within without worrie worst worth would year yearly yen yesterday yet yield you your ' +
    'yoy'
  ).split(' ')
);

/** The everyday words that carry no meaning at all, so sharing them counts for nothing. */
const LITTLE_WORDS = new Set(
  (
    'about above across after again against ahead all also amid among an and another any are around as ' +
    'at back be been before being below between bn but by can cent co could cr crore do down during each ' +
    'either every for from further get go has have he head help her here him his how if in inr into is ' +
    'it its just keep know lakh limited ltd may mn more most much my near no nor not now of off offer on ' +
    'one only onto or other out over pct per percent rs said say she should since so some soon than that ' +
    'the their then there these they thi thin those through till time to too top toward under until up ' +
    'upon very via vs was we well were what when where whether which while who whom why will with within ' +
    'without would yet you your'
  ).split(' ')
);

/** Two headlines further apart than this are two stories, however alike. */
const SAME_STORY_WINDOW_MS = 72 * 60 * 60 * 1000;
/**
 * What each shared word is worth. A telling word (Atomberg) is one point, and an
 * everyday word (order, profit) is half. A long number (13,779) is two: headlines
 * seldom share one by chance.
 */
const TELLING_WORD = 1;
const EVERYDAY_WORD = 0.5;
const LONG_NUMBER = 2;
/** Points for one story, with at least one telling word or long number among them. */
const SAME_STORY_POINTS = 2;
/** And the share of the shorter headline's points that must be shared. */
const SAME_STORY_SHARE = 0.4;
/** Or: nearly the same words throughout, when there are enough to compare. */
const NEAR_COPY_SHARE = 0.75;
const NEAR_COPY_MIN_WORDS = 5;

const UP = /\b(rises?|gains?|jumps?|surges?|climbs?|rall(?:y|ies)|soars?|zooms?|advances?)\b/i;
const DOWN = /\b(falls?|drops?|slips?|slides?|slumps?|declines?|tumbles?|sinks?|plunges?|crash(?:es)?|tanks?|dips?)\b/i;

/** 1 up, -1 down, 0 neither or both. */
function direction(text: string): number {
  const up = UP.test(text);
  const down = DOWN.test(text);
  if (up || down) return Number(up) - Number(down);
  // Read only when nothing else says it: "dips up to 5%" is not a rise.
  return Number(/\bup\b/i.test(text)) - Number(/\bdown\b/i.test(text));
}

/** Words of a headline about the price of the shares, and of one about the whole market. */
const ABOUT_THE_PRICE = /\b(shares?|stocks?|scrip|m-?cap|cap|capitali[sz]ation|outperforms?|underperforms?)\b/i;
const ABOUT_THE_MARKET = /\b(nifty|sensex)/i;
/** The date in India, where the shares trade. */
const dayInIndia = (at: number) => Math.floor((at + 5.5 * 60 * 60 * 1000) / (24 * 60 * 60 * 1000));

const singular = (word: string) => (word.length > 3 && !word.endsWith('ss') ? word.replace(/s$/, '') : word);

const wordsOf = (text: string) =>
  text
    // "MedQuímica" and "Medquimica" are one word.
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .split(/[^\p{L}]+/u)
    .filter((word) => word.length > 1)
    .map(singular);

/** Numbers of three digits or more, without years: "13,779", "661.50". */
const longNumbersOf = (text: string) =>
  [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)]
    .map(([number]) => number.replace(/,/g, '').replace(/\.0+$/, ''))
    .filter((number) => number.replace('.', '').length >= 3 && !/^(?:19|20)\d\d$/.test(number));

interface Reading {
  at: number;
  direction: number;
  priceMove: boolean;
  /** The weekday it names, as in "climbs Tuesday". */
  weekday: string | undefined;
  words: Set<string>;
  telling: Set<string>;
  everyday: Set<string>;
  numbers: Set<string>;
}

function readHeadline(headline: { title: string; pubDate: string }, own: ReadonlySet<string>): Reading {
  const { title } = headline;
  // The company's own name is in every headline, so it says nothing.
  const words = wordsOf(title).filter((word) => !own.has(word));
  const way = direction(title);
  return {
    at: Date.parse(headline.pubDate),
    direction: way,
    priceMove: way !== 0 && ABOUT_THE_PRICE.test(title) && !ABOUT_THE_MARKET.test(title),
    weekday: /\b(?:mon|tues|wednes|thurs|fri)day\b/i.exec(title)?.[0].toLowerCase(),
    words: new Set(words),
    telling: new Set(words.filter((word) => !EVERYDAY_WORDS.has(word))),
    everyday: new Set(words.filter((word) => EVERYDAY_WORDS.has(word) && !LITTLE_WORDS.has(word))),
    numbers: new Set(longNumbersOf(title)),
  };
}

const sharedCount = (a: Set<string>, b: Set<string>) => [...a].filter((word) => b.has(word)).length;
const points = (telling: number, everyday: number, numbers: number) =>
  telling * TELLING_WORD + everyday * EVERYDAY_WORD + numbers * LONG_NUMBER;
const allPoints = (one: Reading) => points(one.telling.size, one.everyday.size, one.numbers.size);

function tellOneStory(a: Reading, b: Reading): boolean {
  if (Math.abs(a.at - b.at) > SAME_STORY_WINDOW_MS) return false;
  // "Shares rise 2%" and "shares fall 2%" differ in one word and mean two stories.
  if (a.direction * b.direction < 0) return false;
  // One day's rise, or fall, is one story, in whatever words and for whatever reason.
  // A headline about Monday can be published on Tuesday, next to one about Tuesday.
  const otherDay = a.weekday && b.weekday && a.weekday !== b.weekday;
  if (a.priceMove && b.priceMove && !otherDay && dayInIndia(a.at) === dayInIndia(b.at)) return true;

  const telling = sharedCount(a.telling, b.telling);
  const numbers = sharedCount(a.numbers, b.numbers);
  if (telling + numbers > 0) {
    const shared = points(telling, sharedCount(a.everyday, b.everyday), numbers);
    if (shared >= SAME_STORY_POINTS && shared / Math.min(allPoints(a), allPoints(b)) >= SAME_STORY_SHARE) return true;
  }

  const shorter = Math.min(a.words.size, b.words.size);
  return shorter >= NEAR_COPY_MIN_WORDS && sharedCount(a.words, b.words) / shorter >= NEAR_COPY_SHARE;
}

/**
 * Keeps the first headline of each story. Pass the newest first.
 *
 * Headlines are joined in chains: when A matches B and B matches C, all three are
 * one story, because publishers pick different details of the same event.
 */
export function oneHeadlinePerStory<T extends { title: string; pubDate: string }>(
  headlines: readonly T[],
  companyNames: readonly string[]
): T[] {
  const own = new Set(companyNames.flatMap(wordsOf));
  const read = headlines.map((headline) => readHeadline(headline, own));
  /** For each headline, the position of the first one that tells its story. */
  const first = read.map((_, i) => i);
  read.forEach((one, i) => {
    for (let j = 0; j < i; j += 1) {
      if (first[i] === first[j] || !tellOneStory(one, read[j])) continue;
      const [keep, join] = first[i] < first[j] ? [first[i], first[j]] : [first[j], first[i]];
      first.forEach((story, k) => {
        if (story === join) first[k] = keep;
      });
    }
  });
  return headlines.filter((_, i) => first[i] === i);
}
