import * as core from '@actions/core';
import * as github from '@actions/github';
import fetch from 'node-fetch';

interface VerificationResult {
  username: string;
  follows: boolean | null;
  starredCount: number;
  walletExists: boolean | null;
  walletBalance: number | null;
  articleUrl: string | null;
  articleLive: boolean | null;
  articleWordCount: number | null;
  isDuplicate: boolean;
  previousClaims: string[];
}

interface Config {
  githubToken: string;
  rustchainNodeUrl: string;
  targetOwner: string;
  ratePerStar: number;
  followBonus: number;
}

function parseConfig(): Config {
  return {
    githubToken: core.getInput('GITHUB_TOKEN'),
    rustchainNodeUrl: core.getInput('RUSTCHAIN_NODE_URL'),
    targetOwner: core.getInput('TARGET_OWNER'),
    ratePerStar: parseFloat(core.getInput('RATE_PER_STAR')),
    followBonus: parseFloat(core.getInput('FOLLOW_BONUS')),
  };
}

function extractInfoFromComment(body: string): { 
  username: string | null, 
  wallet: string | null,
  articleUrl: string | null
} {
  // Extract GitHub username from mentions
  const usernameMatch = body.match(/@(\w+)/);
  const username = usernameMatch ? usernameMatch[1] : null;
  
  // Extract wallet address
  const walletMatch = body.match(/Wallet:?\s+([a-zA-Z0-9_-]+)/i);
  const wallet = walletMatch ? walletMatch[1] : null;
  
  // Extract article URL
  const urlMatch = body.match(/https?:\/\/(dev\.to|medium\.com)[^\s]+/i);
  const articleUrl = urlMatch ? urlMatch[0] : null;
  
  return { username, wallet, articleUrl };
}

async function checkFollow(
  octokit: ReturnType<typeof github.getOctokit>,
  username: string,
  targetOwner: string
): Promise<boolean> {
  try {
    // GitHub API: check if user follows target
    // Returns 204 if yes, 404 if no
    const response = await octokit.request('GET /users/{username}/following/{target_username}', {
      username,
      target_username: targetOwner,
    });
    return response.status === 204;
  } catch (error) {
    // 404 means doesn't follow
    return false;
  }
}

async function countStarredRepos(
  octokit: ReturnType<typeof github.getOctokit>,
  username: string,
  targetOwner: string
): Promise<number> {
  let count = 0;
  let page = 1;
  
  try {
    while (true) {
      const response = await octokit.rest.activity.listReposStarredByUser({
        username,
        per_page: 100,
        page,
      });
      
      if (response.data.length === 0) break;
      
      count += response.data.filter(item => {
        const repo = 'repo' in item ? item.repo : item;
        return 'owner' in repo && repo.owner.login === targetOwner;
      }).length;
      
      if (response.data.length < 100) break;
      page++;
      
      // Rate limiting prevention
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  } catch (error) {
    core.error(`Error counting starred repos: ${error}`);
  }
  
  return count;
}

async function checkWallet(
  nodeUrl: string,
  wallet: string
): Promise<{ exists: boolean, balance: number }> {
  try {
    const url = `${nodeUrl.replace(/\/$/, '')}/wallet/balance?miner_id=${encodeURIComponent(wallet)}`;
    const response = await fetch(url);
    
    if (!response.ok) {
      return { exists: false, balance: 0 };
    }
    
    const data = await response.json() as any;
    const balance = typeof data.balance === 'number' ? data.balance : 0;
    
    return { exists: true, balance };
  } catch (error) {
    core.error(`Error checking wallet: ${error}`);
    return { exists: false, balance: 0 };
  }
}

async function checkArticle(
  articleUrl: string
): Promise<{ live: boolean, wordCount: number | null }> {
  try {
    const response = await fetch(articleUrl, { method: 'HEAD' });
    const live = response.ok;
    
    if (!live) {
      return { live: false, wordCount: null };
    }
    
    // For dev.to/medium, try to get content and count words
    try {
      const contentResponse = await fetch(articleUrl);
      const html = await contentResponse.text();
      
      // Very basic word count - strip HTML and count words
      const text = html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      const wordCount = text.split(' ').length;
      
      return { live: true, wordCount };
    } catch {
      return { live: true, wordCount: null };
    }
  } catch (error) {
    return { live: false, wordCount: null };
  }
}

async function checkPreviousClaims(
  octokit: ReturnType<typeof github.getOctokit>,
  issueNumber: number,
  owner: string,
  repo: string,
  username: string
): Promise<{ isDuplicate: boolean, claims: string[] }> {
  const claims: string[] = [];
  
  try {
    const response = await octokit.rest.issues.listComments({
      owner,
      repo,
      issue_number: issueNumber,
    });
    
    // Check if any existing comment already has this user and is marked PAID
    for (const comment of response.data) {
      if (comment.user?.login === username && comment.body?.includes('PAID')) {
        claims.push(`#${issueNumber} (PAID)`);
      }
    }
  } catch (error) {
    core.error(`Error checking previous claims: ${error}`);
  }
  
  return {
    isDuplicate: claims.length > 0,
    claims,
  };
}

function formatResult(result: VerificationResult, config: Config): string {
  const calculatedPayout = 
    (result.follows ? config.followBonus : 0) + 
    (result.starredCount * config.ratePerStar);
  
  let output = `## 🤖 Automated Verification for @${result.username}\n\n`;
  output += '| Check | Result |\n';
  output += '|-------|--------|\n';
  output += `| Follows @${config.targetOwner} | ${result.follows === null ? '❓ Error checking' : result.follows ? '✅ Yes' : '❌ No'} |\n`;
  output += `| ${config.targetOwner} repos starred | **${result.starredCount}** |\n`;
  
  if (result.walletExists !== null) {
    output += `| Wallet exists | ${result.walletExists ? `✅ Yes (Balance: ${result.walletBalance} RTC)` : '❌ Not found'} |\n`;
  } else {
    output += `| Wallet | ❓ No wallet detected |\n`;
  }
  
  if (result.articleUrl) {
    if (result.articleLive !== null) {
      let articleResult = result.articleLive ? '✅ Live' : '❌ Not reachable';
      if (result.articleWordCount !== null) {
        articleResult += ` (${result.articleWordCount} words)`;
      }
      output += `| Article link | ${articleResult} |\n`;
    }
  } else {
    output += `| Article link | ❓ No article URL detected |\n`;
  }
  
  if (result.isDuplicate) {
    output += `| Previous paid claims | ⚠️ Already paid: ${result.previousClaims.join(', ')} |\n`;
  } else {
    output += `| Previous claims | ✅ No previous payments found |\n`;
  }
  
  output += `\n**💡 Suggested payout**: ${calculatedPayout.toFixed(2)} RTC` +
            ` (${result.follows ? `${config.followBonus} RTC follow bonus + ` : ''}` +
            `${result.starredCount} stars × ${config.ratePerStar} RTC = ${calculatedPayout.toFixed(2)} RTC)\n\n`;
  output += '> *Verification provided by RustChain Bounty Verification Bot*';
  
  return output;
}

async function run(): Promise<void> {
  try {
    const config = parseConfig();
    const octokit = github.getOctokit(config.githubToken);
    const context = github.context;
    
    // Check if this is an issue comment event
    if (!context.payload.issue || !context.payload.comment) {
      core.info('Not an issue comment event, exiting');
      return;
    }
    
    const issueNumber = context.payload.issue.number;
    const commentBody = context.payload.comment.body;
    const commenterUsername = context.payload.comment.user!.login;
    const { owner: repoOwner, repo } = context.repo;
    
    // Check if the comment contains claiming keywords
    if (!/(claiming|claimed|wallet:|stars:|github:)/i.test(commentBody)) {
      core.info('No claiming keywords detected, skipping');
      return;
    }
    
    core.info(`Processing claim from @${commenterUsername} on issue #${issueNumber}`);
    
    // Extract info from comment
    const { username: extractedUsername, wallet, articleUrl } = extractInfoFromComment(commentBody);
    const username = extractedUsername || commenterUsername;
    
    // Run all verifications
    const [follows, starredCount, walletCheck, articleCheck, previousClaims] = await Promise.all([
      checkFollow(octokit, username, config.targetOwner),
      countStarredRepos(octokit, username, config.targetOwner),
      wallet ? checkWallet(config.rustchainNodeUrl, wallet) : Promise.resolve(null),
      articleUrl ? checkArticle(articleUrl) : Promise.resolve(null),
      checkPreviousClaims(octokit, issueNumber, repoOwner, repo, username),
    ]);
    
    const result: VerificationResult = {
      username,
      follows,
      starredCount,
      walletExists: walletCheck ? walletCheck.exists : null,
      walletBalance: walletCheck ? walletCheck.balance : null,
      articleUrl,
      articleLive: articleCheck ? articleCheck.live : null,
      articleWordCount: articleCheck ? articleCheck.wordCount : null,
      isDuplicate: previousClaims ? previousClaims.isDuplicate : false,
      previousClaims: previousClaims ? previousClaims.claims : [],
    };
    
    const comment = formatResult(result, config);
    
    // Post the verification comment
    await octokit.rest.issues.createComment({
      owner: repoOwner,
      repo,
      issue_number: issueNumber,
      body: comment,
    });
    
    core.info('Verification complete, comment posted');
  } catch (error) {
    core.setFailed(`Action failed: ${error}`);
  }
}

run();
