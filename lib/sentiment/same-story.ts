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

/** Two headlines further apart than this are two stories, however alike. */
const SAME_STORY_WINDOW_MS = 72 * 60 * 60 * 1000;
/** Telling words two headlines must share: one is a topic, two are a story. */
const SHARED_WORDS = 2;
/** And the share of the shorter headline's telling words that must match. */
const SHARED_SHARE = 0.3;
/** Or: nearly the same words throughout, when there are enough to compare. */
const NEAR_COPY_SHARE = 0.75;
const NEAR_COPY_MIN_WORDS = 5;

const UP = /\b(rises?|gains?|jumps?|surges?|climbs?|rall(?:y|ies)|soars?|advances?|up)\b/i;
const DOWN = /\b(falls?|drops?|slips?|slides?|slumps?|declines?|tumbles?|sinks?|plunges?|dips?|down)\b/i;
/** "Shares rise 2%" and "shares fall 2%" differ in one word and mean two stories. */
const opposite = (a: string, b: string) =>
  (UP.test(a) && !DOWN.test(a) && DOWN.test(b) && !UP.test(b)) || (DOWN.test(a) && !UP.test(a) && UP.test(b) && !DOWN.test(b));

const singular = (word: string) => (word.length > 3 && !word.endsWith('ss') ? word.replace(/s$/, '') : word);

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .split(/[^\p{L}]+/u)
    .filter((word) => word.length > 1)
    .map(singular);

/** A headline's words without the company's own name. */
function otherWords(headline: string, companyNames: readonly string[]): Set<string> {
  const own = new Set(companyNames.flatMap(wordsOf));
  return new Set(wordsOf(headline).filter((word) => !own.has(word)));
}

const sharedCount = (a: Set<string>, b: Set<string>) => [...a].filter((word) => b.has(word)).length;

/** Keeps the first headline of each story. Pass the newest first. */
export function oneHeadlinePerStory<T extends { title: string; pubDate: string }>(
  headlines: readonly T[],
  companyNames: readonly string[]
): T[] {
  const kept: { headline: T; words: Set<string>; telling: Set<string>; at: number }[] = [];
  for (const headline of headlines) {
    const words = otherWords(headline.title, companyNames);
    const telling = new Set([...words].filter((word) => !EVERYDAY_WORDS.has(word)));
    const at = Date.parse(headline.pubDate);
    const alreadyTold = kept.some((other) => {
      if (Math.abs(other.at - at) > SAME_STORY_WINDOW_MS || opposite(other.headline.title, headline.title)) return false;
      const shared = sharedCount(telling, other.telling);
      if (shared >= SHARED_WORDS && shared / Math.min(telling.size, other.telling.size) >= SHARED_SHARE) return true;
      const shorter = Math.min(words.size, other.words.size);
      return shorter >= NEAR_COPY_MIN_WORDS && sharedCount(words, other.words) / shorter >= NEAR_COPY_SHARE;
    });
    if (!alreadyTold) kept.push({ headline, words, telling, at });
  }
  return kept.map((entry) => entry.headline);
}
