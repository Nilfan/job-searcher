# Searching for jobs

**English** · [Русский](ru/03-search.md)

[README](../README.md) · Previous: [About me & resume](02-profile-and-resume.md) · Next: [Jobs](04-jobs.md)

A search researches new vacancies and checks them against your saved profile and the choices for that run. It is not a keyword scraper: it checks the actual work, location and evidence at employer sources.

## Prepare the run

1. Save a resume and at least one work country in **About me & resume**.
2. Open **Search → Start search**.
3. Choose the account/model, desired number of jobs and full CV or summary. Review countries, rules, company exclusions, preferences and history.
4. Choose a direction. Changes here are for this run unless you explicitly save a supported block to your settings.

![Search parameters](images/search-parameters.png)

| Direction          | Use it when…                                                                    |
| ------------------ | ------------------------------------------------------------------------------- |
| Automatic          | You want the model to choose directions from your profile and enabled interests |
| Choose directions  | You want suggestions first, then select the directions to research              |
| Your own direction | You have a concrete focus: “Frontend roles building experiment dashboards”      |
| Free search        | You want broad exploration without a specific direction                         |

Directions and preferences never override hard rules. Previously researched employers are not automatically blacklisted; the same employer can have a new role. History helps avoid repeating the same work, but an inaccessible page is not proof that a whole direction is exhausted.

## Confirm what will be sent

Click **Check parameters** to see the brief and prompt. Confirm the provider, countries, resume variant and enabled context. Only the final **Start search** sends the request.

![Confirmation before a demo search](images/search-confirmation.png)

The chosen provider is fixed for the operation. Changing the sidebar selection afterward does not move the running search. One AI operation runs at a time across the app.

## Read the outcome

![Completed demo search](images/search-results.png)

The search works in bounded batches. Progress shows what is being researched, and saved batches remain available if you stop or a later step fails.

- **Found jobs** are ordered using rule fit, the model's interest estimate and how well the facts are confirmed. Open details and verify the sources.
- **Dropped** explains why candidates were left out, such as a rule violation, a duplicate or an excluded company.
- **Companies to watch** are promising employers without a matching vacancy found in that run.
- **Search logs** show the progress and outcome; the run's prompt can be inspected again.

The requested count is a ceiling, not a promise. No matches, blocked pages and usage limits are legitimate outcomes. Sources may omit salary or work-authorization details; unknown facts remain unknown. Fresh verification matters because vacancies change.

## Improve the next search

Rate useful and unhelpful examples in Jobs and Companies, explain the reasons, then explicitly rebuild the corresponding preference cards. Include the cards you agree with in your next run. See [job feedback](04-jobs.md) and [company feedback](05-companies.md).

Schedule is currently disabled in the navigation while its directed-search workflow is revised. Existing saved schedules can still execute while the application is running.
