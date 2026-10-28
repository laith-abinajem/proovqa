// Entry point: `pnpm proov ci https://staging.shop.com --fail-on S2 --junit proov.xml`
import { main } from './proov.js';

process.exit(await main(process.argv.slice(2), process.env));
