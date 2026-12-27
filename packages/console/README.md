# @workcell/console

The read-only page of the host: the queue, the workers, the tasks done and the feedback of the agents.

A distribution builds it once, and passes `consoleRoute` of `@workcell/host` to its operator listener. Each integration it hands over, a chat, a tracker or a code host, brings its part of the page, and what it leaves out does not show. `mcpApp` serves the same views inside any MCP client.

## Bring your design system

The page reads every colour, font, radius and status colour from CSS custom properties, the semantic names of shadcn plus the status and diff tokens of Workcell. `src/theme.css` holds the default theme and is the contract: every token it sets is one a distribution can set.

A distribution passes a brand:

- Its stylesheets, in order. The page loads each one inside `@layer brand`, the last cascade layer of the page, so a token they set always wins and a token they skip keeps its default. A design system that ships its own tokens comes first, then a short stylesheet that maps them onto the names of `src/theme.css`. Colours take `light-dark()` to cover both schemes in one declaration.
- Its logo, which replaces the mark of the sidebar.
- A folder of assets, such as fonts, that the stylesheets reach under `/brand/assets/`.

The name of the brand titles the page. Nothing else changes: the layout, the components and the words stay those of Workcell, so every distribution gets each fix of the page.

## Work on it

`pnpm --filter @workcell/console dev` serves the page on demo data, with no host, no database and no model key.
