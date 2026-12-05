# Companies: facts, interest and preferences

**English** · [Русский](ru/05-companies.md)

[README](../README.md) · Previous: [Jobs](04-jobs.md)

Company cards help you separate “I like this employer's product” from “this particular vacancy suits me.” Searches add employers automatically; you can also build your own research list.

![Companies with demo data](images/companies.png)

## Add and identify a company

Enter its name and press **Add**. Adding a name saves it locally; it does not start web research or look for vacancies.

Open the company to see its basic information, rating, note, status, sources and linked jobs. If several employers share a name, enter the official website in **Edit basic information** before researching it. Similar names must not be treated as the same business.

![A company card and its basic information](images/company-details.png)

## Fill Basic Information

1. Tick companies in the list, or use **Queue basic info** in a card.
2. Press **Fill Basic Information**.
3. Review the selected companies, AI account and model, then start.
4. Check the outcome and sources. Resolve ambiguous names or fill missing fields yourself.

| Field        | What it tells you                      | Example                                         |
| ------------ | -------------------------------------- | ----------------------------------------------- |
| Website      | Which business this is                 | The employer's official site                    |
| Product      | What it makes                          | A platform for running product experiments      |
| Industry     | The market or domain                   | Developer tools                                 |
| Product type | The kind of offering                   | B2B SaaS                                        |
| Description  | What users do with the product         | Teams configure experiments and compare metrics |
| Stack        | Confirmed technologies, when available | React; unknown if not sourced                   |

The basic lookup researches the company, not its open jobs or salaries. By default it fills empty fields and keeps existing values. **Update existing information** researches again and can replace the basic facts; your stars, note and status stay. Basic completeness requires website, product, industry, product type and description; an unknown stack does not block it.

## My interest: four stars

Company ratings use **1–4**, while job ratings use 1–5.

| Stars | Meaning         |
| ----- | --------------- |
| 1     | Not interested  |
| 2     | Some interest   |
| 3     | Interested      |
| 4     | Very interested |

Add the reason: “I like tools used daily by engineers” or “The product is interesting, but I do not enjoy this industry.” A low rating reduces neither access nor visibility automatically. To exclude an employer, use its list status.

## Company status and exclusions

- **Known** means the employer is saved, not forbidden.
- **Applied** and **Interview** track application activity; a different new role may still be found.
- **Rejected me** and **Excluded** are blocking statuses in the search exclusion list. Use Excluded for your deliberate company-wide ban.
- A **Watching** indication means a search found a promising company without a matching open job; it is not a star rating or evidence of a vacancy.

Statuses may follow linked application activity, as explained in [Jobs](04-jobs.md). Review the company exclusions in the search parameters before confirming a run; the confirmed run can have its own choices.

## Company preferences

![Company preference preparation and cards](images/company-preferences.png)

The purpose is to turn several specific opinions into useful guidance for finding **new, similar employers**.

1. Add companies and fill their basic information.
2. Rate them with stars. For the current company-preference build, a company needs both a rating and basic information; a bare name or an unrated company is insufficient.
3. Open **Companies → Preferences** and click **Build company preferences**. The preparation panel shows what is missing and how many companies are unrated.
4. Review each card, including its supporting facts and uncertainty. Enable the ones that reflect your interests; add your own wishes when needed.
5. Include company preferences in your next search, alongside job preferences if you want both.

Example: several high-rated observability and testing products may suggest a preference for developer-facing tools. That should help discover new employers, not restrict searches to the companies you already entered.

Preference building uses saved records with the web switched off and consumes the selected AI account's allowance. Facts, stars and notes may make an existing profile outdated; rebuild explicitly. Generated cards are suggestions, and sparse evidence can produce tentative or no conclusions. Your own preferences survive rebuilds.

A disabled card is kept but not used. “Lower priority” is a soft preference, not a blacklist. A company rating never changes a linked job's rating, and a job rating never changes the company's rating.
