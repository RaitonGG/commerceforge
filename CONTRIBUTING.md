# Contributing

Thanks for helping. CommerceForge is licensed under AGPL-3.0, and the maintainer also offers commercial licenses to companies that cannot meet AGPL terms. To keep that possible, every contribution needs a short sign-off.

## Sign-off

By opening a pull request you agree that:

1. You wrote the contribution, or have the right to submit it.
2. You license it to the project under AGPL-3.0, and you grant the maintainer the right to also license it under other terms, including commercial licenses.

Add this line to each commit message:

```
Signed-off-by: Your Name <you@example.com>
```

(`git commit -s` adds it for you.)

## Before you open a pull request

```bash
npm run typecheck
npm test
```

Both must pass. Changes to spend authorization, publishing or unit economics also need `npm run verify`.

## Ground rules

- Never commit credentials, tokens or `.env` files.
- Never fabricate metrics, supplier data, testimonials or provider capabilities. Missing data shows as missing.
- Nothing may publish a store or a campaign, or spend money, without the user's explicit authorization of the exact amount.
