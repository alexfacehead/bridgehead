// Publishes the built game (dist/) to the gh-pages branch, which GitHub Pages serves.
// Run with `npm run deploy` after committing your changes.
import { execSync } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';
const run = (command, cwd = 'dist') => execSync(command, { cwd, stdio: 'inherit' });
const remote = execSync('git remote get-url origin').toString().trim();
const name = execSync('git config user.name').toString().trim(), email = execSync('git config user.email').toString().trim();
writeFileSync('dist/.nojekyll', '');
rmSync('dist/.git', { recursive: true, force: true });
run('git init -q -b gh-pages');
run(`git -c user.name="${name}" -c user.email="${email}" add -A`);
run(`git -c user.name="${name}" -c user.email="${email}" commit -q -m "Deploy"`);
run(`git push -q -f "${remote}" gh-pages`);
rmSync('dist/.git', { recursive: true, force: true });
console.log('Published to the gh-pages branch.');
