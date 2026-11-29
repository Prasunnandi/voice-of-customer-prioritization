/**
 * Linear & Jira Issue Creation Webhook Integration Client
 * Translates prioritized Voice-of-Customer (VoC) and RICE-scored roadmap initiatives
 * directly into actionable issues and user stories across Linear and Jira Cloud APIs.
 */

const https = require('https');
const http = require('http');

/**
 * Standard priority mapping from RICE score tiers to Linear/Jira priorities
 */
function mapRiceToPriority(riceScore) {
  if (riceScore >= 200) {
    return { linear: 1, jira: 'Highest', label: 'Urgent' };
  } else if (riceScore >= 100) {
    return { linear: 2, jira: 'High', label: 'High' };
  } else if (riceScore >= 50) {
    return { linear: 3, jira: 'Medium', label: 'Medium' };
  } else {
    return { linear: 4, jira: 'Low', label: 'Low' };
  }
}

/**
 * Formats rich markdown description for project trackers
 */
function buildIssueDescription(item) {
  const reach = item.reach || item.reachCount || 1000;
  const impact = item.impact || 3;
  const confidence = item.confidence || 0.8;
  const effort = item.effort || 2;
  const riceScore = item.riceScore || Math.round((reach * impact * confidence) / effort);

  const verbatims = item.customerQuotes || item.verbatimQuotes || [
    'Crucial for our enterprise team onboarding workflow.',
    'Frequently requested in Q3 executive review meetings.'
  ];

  return `## Voice of Customer (VoC) Roadmap Export

**Summary:** ${item.summary || item.description || 'High-priority feature initiative prioritized via VoC feedback synthesis.'}

### RICE Prioritization Breakdown
- **Reach:** ${reach.toLocaleString()} active users / accounts
- **Impact:** ${impact}/5 (Strategic business leverage)
- **Confidence:** ${Math.round(confidence * 100)}%
- **Effort:** ${effort} engineer-months
- **RICE Score:** **${riceScore}**

### Customer Verbatim Feedback Evidence
${verbatims.map(q => `> "${q}"`).join('\n')}

---
*Generated automatically by Voice of Customer Prioritization Engine on ${new Date().toISOString().split('T')[0]}*
`;
}

class LinearClient {
  /**
   * @param {Object} options
   * @param {string} [options.apiKey] - Linear Personal API Key or OAuth token
   * @param {string} [options.teamId='ENG'] - Target Linear team ID or key
   * @param {boolean} [options.mockMode=true] - When true, simulates API without external network dependency
   */
  constructor(options = {}) {
    this.apiKey = options.apiKey || process.env.LINEAR_API_KEY || 'lin_api_mock_key';
    this.teamId = options.teamId || 'TEAM_CORE_ENG';
    this.mockMode = options.mockMode !== undefined ? options.mockMode : (!process.env.LINEAR_API_KEY);
    this.apiUrl = 'https://api.linear.app/graphql';
  }

  /**
   * Builds GraphQL mutation payload for Linear issueCreate
   */
  buildGraphQLPayload(item, options = {}) {
    const priority = mapRiceToPriority(item.riceScore || 120).linear;
    const teamId = options.teamId || this.teamId;
    const title = item.title || item.name || 'VoC Roadmap Initiative';
    const description = buildIssueDescription(item);

    const query = `
      mutation CreateVocIssue($input: IssueCreateInput!) {
        issueCreate(input: $input) {
          success
          issue {
            id
            identifier
            title
            url
            priority
            createdAt
          }
        }
      }
    `;

    const variables = {
      input: {
        teamId,
        title,
        description,
        priority,
        labelIds: options.labelIds || ['lbl-voc-feedback', 'lbl-high-priority']
      }
    };

    return { query, variables };
  }

  /**
   * Creates an issue in Linear
   */
  async createIssue(item, options = {}) {
    const payload = this.buildGraphQLPayload(item, options);

    if (this.mockMode) {
      const issueNumber = Math.floor(100 + Math.random() * 900);
      return {
        success: true,
        mocked: true,
        issue: {
          id: `lin_issue_${Date.now()}`,
          identifier: `ENG-${issueNumber}`,
          title: payload.variables.input.title,
          priority: payload.variables.input.priority,
          url: `https://linear.app/team/issue/ENG-${issueNumber}`,
          createdAt: new Date().toISOString()
        }
      };
    }

    // Live HTTP execution if real API key configured
    return new Promise((resolve, reject) => {
      const postData = JSON.stringify(payload);
      const url = new URL(this.apiUrl);
      const req = https.request({
        hostname: url.hostname,
        path: url.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': this.apiKey,
          'Content-Length': Buffer.byteLength(postData)
        }
      }, (res) => {
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            if (parsed.errors) {
              reject(new Error(`Linear GraphQL Error: ${JSON.stringify(parsed.errors)}`));
            } else {
              resolve(parsed.data.issueCreate);
            }
          } catch (e) {
            reject(e);
          }
        });
      });

      req.on('error', reject);
      req.write(postData);
      req.end();
    });
  }
}

class JiraClient {
  /**
   * @param {Object} options
   * @param {string} [options.host] - e.g. 'company.atlassian.net'
   * @param {string} [options.email] - Atlassian user email
   * @param {string} [options.apiToken] - Jira API Token
   * @param {string} [options.projectKey='PROD'] - Jira project key
   * @param {boolean} [options.mockMode=true]
   */
  constructor(options = {}) {
    this.host = options.host || process.env.JIRA_HOST || 'acme.atlassian.net';
    this.email = options.email || process.env.JIRA_EMAIL || 'bot@acme.corp';
    this.apiToken = options.apiToken || process.env.JIRA_API_TOKEN || 'mock_token';
    this.projectKey = options.projectKey || 'VOC';
    this.mockMode = options.mockMode !== undefined ? options.mockMode : (!process.env.JIRA_API_TOKEN);
  }

  /**
   * Builds Jira Cloud REST API issue payload
   */
  buildJiraPayload(item, options = {}) {
    const priorityName = mapRiceToPriority(item.riceScore || 120).jira;
    const projectKey = options.projectKey || this.projectKey;
    const summary = item.title || item.name || 'VoC Roadmap Initiative';
    const description = buildIssueDescription(item);

    return {
      fields: {
        project: { key: projectKey },
        summary: `[VoC] ${summary}`,
        description: {
          type: 'doc',
          version: 1,
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: description
                }
              ]
            }
          ]
        },
        issuetype: { name: options.issueType || 'Story' },
        priority: { name: priorityName },
        labels: ['voice-of-customer', 'rice-prioritized', 'q4-roadmap']
      }
    };
  }

  /**
   * Creates an issue in Jira Cloud
   */
  async createIssue(item, options = {}) {
    const payload = this.buildJiraPayload(item, options);

    if (this.mockMode) {
      const issueKey = `${payload.fields.project.key}-${Math.floor(1000 + Math.random() * 9000)}`;
      return {
        success: true,
        mocked: true,
        issue: {
          id: `jira_${Date.now()}`,
          key: issueKey,
          url: `https://${this.host}/browse/${issueKey}`,
          summary: payload.fields.summary,
          priority: payload.fields.priority.name,
          createdAt: new Date().toISOString()
        }
      };
    }

    return new Promise((resolve, reject) => {
      const postData = JSON.stringify(payload);
      const authHeader = 'Basic ' + Buffer.from(`${this.email}:${this.apiToken}`).toString('base64');
      const req = https.request({
        hostname: this.host,
        path: '/rest/api/3/issue',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': authHeader,
          'Content-Length': Buffer.byteLength(postData)
        }
      }, (res) => {
        let body = '';
        res.on('data', chunk => body += chunk);
        res.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            if (res.statusCode >= 200 && res.statusCode < 300) {
              resolve({
                success: true,
                issue: {
                  id: parsed.id,
                  key: parsed.key,
                  url: `https://${this.host}/browse/${parsed.key}`
                }
              });
            } else {
              reject(new Error(`Jira API Error (${res.statusCode}): ${body}`));
            }
          } catch (e) {
            reject(e);
          }
        });
      });

      req.on('error', reject);
      req.write(postData);
      req.end();
    });
  }
}

/**
 * Unified Webhook Dispatcher
 */
class VocIntegrationDispatcher {
  constructor(options = {}) {
    this.linear = new LinearClient(options.linear);
    this.jira = new JiraClient(options.jira);
    this.dispatchHistory = [];
  }

  /**
   * Exports a prioritized item to specified destination(s)
   * @param {Object} item - RICE roadmap initiative
   * @param {'ALL'|'LINEAR'|'JIRA'} destination
   * @param {Object} [options]
   */
  async exportItem(item, destination = 'ALL', options = {}) {
    const results = {
      timestamp: new Date().toISOString(),
      initiativeId: item.id || `voc-${Date.now()}`,
      title: item.title,
      riceScore: item.riceScore,
      exports: {}
    };

    if (destination === 'ALL' || destination === 'LINEAR') {
      try {
        results.exports.linear = await this.linear.createIssue(item, options.linear);
      } catch (err) {
        results.exports.linear = { success: false, error: err.message };
      }
    }

    if (destination === 'ALL' || destination === 'JIRA') {
      try {
        results.exports.jira = await this.jira.createIssue(item, options.jira);
      } catch (err) {
        results.exports.jira = { success: false, error: err.message };
      }
    }

    this.dispatchHistory.push(results);
    return results;
  }

  getHistory() {
    return this.dispatchHistory;
  }
}

const defaultDispatcher = new VocIntegrationDispatcher();

module.exports = {
  LinearClient,
  JiraClient,
  VocIntegrationDispatcher,
  defaultDispatcher,
  mapRiceToPriority,
  buildIssueDescription,
  exportItem: (item, dest, opts) => defaultDispatcher.exportItem(item, dest, opts)
};
