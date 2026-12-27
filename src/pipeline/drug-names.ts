/**
 * Turn a prescription description into its generic ingredient names.
 *
 *   "24 HR Metformin hydrochloride 500 MG Extended Release Oral Tablet" -> ["metformin"]
 *   "Acetaminophen 325 MG / oxyCODONE Hydrochloride 5 MG Oral Tablet"
 *                                              -> ["acetaminophen", "oxycodone"]
 */

/** Products described only by brand. The ingredients cannot be read from the text. */
const BRANDS: Record<string, string[]> = {
  camila: ["norethindrone"],
  errin: ["norethindrone"],
  "estrostep fe": ["ethinyl estradiol", "ferrous fumarate", "norethindrone"],
  jolivette: ["norethindrone"],
  kyleena: ["levonorgestrel"],
  levora: ["ethinyl estradiol", "levonorgestrel"],
  liletta: ["levonorgestrel"],
  mirena: ["levonorgestrel"],
  natazia: ["dienogest", "estradiol valerate"],
  norinyl: ["mestranol", "norethindrone"],
  nuvaring: ["ethinyl estradiol", "etonogestrel"],
  "ortho tri-cyclen": ["ethinyl estradiol", "norgestimate"],
  pulmozyme: ["dornase alfa"],
  seasonique: ["ethinyl estradiol", "levonorgestrel"],
  trinessa: ["ethinyl estradiol", "norgestimate"],
  verzenio: ["abemaciclib"],
  yaz: ["drospirenone", "ethinyl estradiol"],
};

/** Here the "salt" word is part of the drug's name, so it must not be removed. */
const KEEP_WHOLE = new Set(["calcium carbonate", "ferrous sulfate", "sodium chloride"]);

/** Same ingredient, written in a different word order. */
const SYNONYMS: Record<string, string> = {
  "insulin human isophane": "insulin isophane",
  "regular insulin human": "insulin regular",
};

const LEADING_PACKAGE = /^(nda\d+|abuse-deterrent|[\d.]+\s*(hr|ml|actuat))\s+/;
const FROM_FIRST_STRENGTH = /\s+[\d.]+\s*(mg|mcg|unt|ml|g|%).*$/;
const DOSE_FORM = /\s+(transdermal|oral|topical|injectable|injection|tablet|capsule|patch).*$/;
/** The FDA adds four random letters to biologic names, e.g. "hyaluronidase-oysk". */
const BIOLOGIC_SUFFIX = /-[a-z]{4}$/;
const SALT_OR_VARIANT = new RegExp(
  "\\s+(hydrochloride|hydrocholoride|hydrobromide|sodium|potassium|bitartrate|monohydrate|" +
    "sulfate|succinate|propionate|acetate|maleate|modified|macrocrystals|porcine)$",
);

export function genericNames(description: string): string[] {
  const text = description
    .toLowerCase()
    .replace(/\[.*?\]/g, " ") // brand in brackets, e.g. [Humulin]
    .replace(/\(.*?\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const brand = Object.keys(BRANDS).find((name) => text === name || text.startsWith(`${name} `));
  if (brand) return BRANDS[brand] ?? [];

  // " / " separates ingredients. "MG/ML" is a unit, so a bare slash only counts
  // between two long words, as in "acetaminophen/hydrocodone".
  const names = text.split(/\s\/\s|(?<=[a-z]{5})\/(?=[a-z]{5})/).map(ingredientName);
  return [...new Set(names)].filter((name) => name !== "").sort();
}

function ingredientName(part: string): string {
  let name = part.trim();
  while (LEADING_PACKAGE.test(name)) name = name.replace(LEADING_PACKAGE, "");
  name = name.replace(FROM_FIRST_STRENGTH, "").replace(DOSE_FORM, "").replace(BIOLOGIC_SUFFIX, "").trim();
  while (!KEEP_WHOLE.has(name) && SALT_OR_VARIANT.test(name)) name = name.replace(SALT_OR_VARIANT, "");
  return SYNONYMS[name] ?? name;
}
