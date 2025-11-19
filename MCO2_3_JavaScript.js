/********************
Last names: Abdulrahman, Bilanes, Cruz, Nicolas
Language: JavaScript
Paradigm(s): Procedural, Asynchronous, Functional
********************/

import * as readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import * as fs from 'node:fs/promises';
import { parse } from 'csv-parse/sync';

const rl = readline.createInterface({ input, output });

const CSV_FILE = 'dpwh_flood_control_projects.csv';
const MIN_PROJECT_COUNT = 5;
const BASELINE_DELAY_DAYS = 90;
const HIGH_RISK_THRESHOLD = 50;
const TOP_CONTRACTORS_LIMIT = 15;
const DATE_FORMAT_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const CLUSTERED_CONTRACT_REGEX = /Clustered with Contract ID\s+([\w\-.]+)/i;
const MYCA_PROJECT_REGEX = /MYCA with Project ID\s+([\w\-.]+)/i;
const YEAR_FILTER_START = 2021;
const YEAR_FILTER_END = 2023;
const DELAY_DAYS_THRESHOLD = 30; // used for delaysOver30 calculation
const MAX_SAMPLE_ERRORS = 5; // max number of sample errors to display
const YOY_BASELINE_YEAR = '2021';
const PERCENT_SCALE = 100; // multiplier for percentages and normalized scores
const MAX_PERCENT = 100; // maximum percent value (for capping indices)

// Normalizes contract IDs to uppercase for case-insensitive matching.
function normalizeId(id) {
  return id ? String(id).trim().toUpperCase() : null;
}

// Helper function to validate and parse date
function isValidDate(dateStr) {
  if (!dateStr || !DATE_FORMAT_REGEX.test(dateStr)) return false;
  const [year, month, day] = dateStr.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

// Register alias mapping for clustered contracts
function registerAlias(aliasMap, aliasId, contractId) {
  const normalizedAlias = normalizeId(aliasId);
  const normalizedContractId = normalizeId(contractId);
  if (!normalizedAlias || !normalizedContractId) {
    return;
  }

  if (!aliasMap.has(normalizedAlias)) {
    aliasMap.set(normalizedAlias, new Set());
  }

  aliasMap.get(normalizedAlias).add(normalizedContractId);
}

// Convert value to number, handling currency symbols, commas, and parentheses notation for negatives
function toNumeric(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    // If the string contains alphabetic characters (letters), treat as non-numeric to avoid
    // incorrectly parsing references like "Clustered with Contract ID ABC-123" into -123.
    if (/[A-Za-z]/.test(value)) return null;
    // Remove currency symbols, commas, and whitespace.
    let normalized = value.replace(/\s+/g, '');
    normalized = normalized.replace(/[^\d\-().]/g, ''); // keep digits, minus, parentheses, dot
    // Handle parentheses negative notation: (100) → -100
    const parenthesized = normalized.match(/^\((.*)\)$/);
    if (parenthesized) {
      normalized = '-' + parenthesized[1];
    }
    if (normalized === '') return null;
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

// Build lookup maps for contract financial values and cluster aliases
function buildContractValueMap(records) {
  const lookup = new Map(); // Maps contractId → aggregated budget/cost data
  const aliasMap = new Map(); // Maps alias IDs → Set of actual contract IDs
  const projectLookup = new Map(); // Maps projectId → budget/cost data for MYCA

  records.forEach((row) => {
    // Normalize contract ID for consistent lookups
    const contractId = normalizeId(row.ContractId);
    if (!contractId) {
      return;
    }

    // Parse financial values, but avoid trying to parse cluster or MYCA references as numbers
    const isBudgetClusterOrMyca =
      typeof row.ApprovedBudgetForContract === 'string' &&
      (row.ApprovedBudgetForContract.match(CLUSTERED_CONTRACT_REGEX) ||
        row.ApprovedBudgetForContract.match(MYCA_PROJECT_REGEX));
    const isCostClusterOrMyca =
      typeof row.ContractCost === 'string' &&
      (row.ContractCost.match(CLUSTERED_CONTRACT_REGEX) ||
        row.ContractCost.match(MYCA_PROJECT_REGEX));

    const approvedBudget = isBudgetClusterOrMyca
      ? null
      : toNumeric(row.ApprovedBudgetForContract);
    const contractCost = isCostClusterOrMyca
      ? null
      : toNumeric(row.ContractCost);

    // Initialize lookup entry if this is first occurrence of this contract
    if (!lookup.has(contractId)) {
      lookup.set(contractId, {
        budgetMax: null, // Largest budget value seen
        budgetSum: 0, // Sum of all budget values (for clustered contracts)
        budgetCount: 0, // Count of budget entries
        costMax: null, // Largest cost value seen
        costSum: 0, // Sum of all cost values (for clustered contracts)
        costCount: 0, // Count of cost entries
      });
    }

    const existing = lookup.get(contractId);

    // Update budget aggregations
    if (approvedBudget !== null) {
      existing.budgetMax =
        existing.budgetMax === null
          ? approvedBudget
          : Math.max(existing.budgetMax, approvedBudget);
      existing.budgetSum += approvedBudget;
      existing.budgetCount += 1;
    }

    // Update cost aggregations
    if (contractCost !== null) {
      existing.costMax =
        existing.costMax === null
          ? contractCost
          : Math.max(existing.costMax, contractCost);
      existing.costSum += contractCost;
      existing.costCount += 1;
    }

    // Check if budget field references a clustered contract
    const budgetClusterMatch =
      typeof row.ApprovedBudgetForContract === 'string'
        ? row.ApprovedBudgetForContract.match(CLUSTERED_CONTRACT_REGEX)
        : null;
    if (budgetClusterMatch) {
      registerAlias(aliasMap, budgetClusterMatch[1], contractId);
    }

    // Check if cost field references a clustered contract
    const costClusterMatch =
      typeof row.ContractCost === 'string'
        ? row.ContractCost.match(CLUSTERED_CONTRACT_REGEX)
        : null;
    if (costClusterMatch) {
      registerAlias(aliasMap, costClusterMatch[1], contractId);
    }

    // Build project-level lookup for MYCA references
    const projectId = row.ProjectId;
    if (projectId) {
      if (!projectLookup.has(projectId)) {
        projectLookup.set(projectId, {
          budgetValues: [],
          costValues: [],
        });
      }

      const projEntry = projectLookup.get(projectId);
      if (approvedBudget !== null) {
        projEntry.budgetValues.push(approvedBudget);
      }
      if (contractCost !== null) {
        projEntry.costValues.push(contractCost);
      }
    }
  });

  return { contractLookup: lookup, aliasMap, projectLookup };
}

// Resolve a financial value (budget or cost) from raw data, handling clustered contract references
function resolveFinancialValue(
  rawValue,
  contractId,
  contractLookup,
  aliasLookup,
  field,
  projectLookup = null
) {
  // Check for MYCA reference first
  const mycaMatch =
    typeof rawValue === 'string' ? rawValue.match(MYCA_PROJECT_REGEX) : null;

  if (mycaMatch && projectLookup) {
    const refProjectId = mycaMatch[1].trim();
    if (projectLookup.has(refProjectId)) {
      const projEntry = projectLookup.get(refProjectId);
      const values =
        field === 'budget' ? projEntry.budgetValues : projEntry.costValues;

      if (values.length > 0) {
        // Use the maximum value
        const refValue = Math.max(...values);
        return {
          value: refValue,
          clustered: false,
          resolved: true,
          referenceId: refProjectId,
          referenceType: 'myca',
        };
      }
    }

    return {
      value: null,
      clustered: false,
      resolved: false,
      referenceId: refProjectId,
      referenceType: 'myca',
    };
  }

  // Check if value is a cluster reference (e.g., "Clustered with Contract ID ABC123")
  const clusterMatch =
    typeof rawValue === 'string'
      ? rawValue.match(CLUSTERED_CONTRACT_REGEX)
      : null;

  // If the value wasn't handled as MYCA or CLUSTER, try numeric parsing as a fallback
  if (!clusterMatch) {
    const numeric = toNumeric(rawValue);
    if (numeric !== null) {
      return {
        value: numeric,
        clustered: false,
        resolved: true,
        referenceId: null,
        referenceType: 'direct',
      };
    }
  }
  // Determine which ID to look up: clustered reference ID or current contract ID
  const lookupId =
    (clusterMatch && normalizeId(clusterMatch[1])) ||
    normalizeId(contractId) ||
    null;

  // Helper to resolve value from contract lookup map
  const resolveFromLookup = (id) => {
    if (!id) return null;
    if (!contractLookup.has(id)) return null;
    const entry = contractLookup.get(id);
    if (field === 'budget') {
      // Prefer max budget value; fallback to sum of clustered budgets
      const refValue =
        entry.budgetMax !== null
          ? entry.budgetMax
          : entry.budgetCount > 0
            ? entry.budgetSum
            : null;
      if (refValue === null) return null;
      return { refValue, referenceId: id };
    }
    if (field === 'cost') {
      // Prefer max cost value; fallback to sum of clustered costs
      const refValue =
        entry.costMax !== null
          ? entry.costMax
          : entry.costCount > 0
            ? entry.costSum
            : null;
      if (refValue === null) return null;
      return { refValue, referenceId: id };
    }
    return null;
  };

  // Try direct lookup first
  const direct = resolveFromLookup(lookupId);
  if (direct) {
    return {
      value: direct.refValue,
      clustered: Boolean(clusterMatch),
      resolved: true,
      referenceId: direct.referenceId,
      referenceType: 'cluster',
    };
  }

  // If direct lookup failed, try alias mappings (for clustered contracts)
  if (lookupId && aliasLookup.has(lookupId)) {
    for (const aliasId of aliasLookup.get(lookupId)) {
      const aliased = resolveFromLookup(aliasId);
      if (aliased) {
        return {
          value: aliased.refValue,
          clustered: Boolean(clusterMatch),
          resolved: true,
          referenceId: aliased.referenceId,
          referenceType: 'cluster',
        };
      }
    }
  }

  // As a fallback, if we were resolving a cluster and it failed, try resolving using the
  // current contract ID to handle cases where the cluster text references a missing
  // or alternate ID.
  const normalizedContractId = normalizeId(contractId);
  if (
    clusterMatch &&
    normalizedContractId &&
    normalizedContractId !== lookupId
  ) {
    const fallback = resolveFromLookup(normalizedContractId);
    if (fallback) {
      return {
        value: fallback.refValue,
        clustered: Boolean(clusterMatch),
        resolved: true,
        referenceId: fallback.referenceId,
        referenceType: 'cluster',
      };
    }
  }

  // Unable to resolve - return null with metadata
  return {
    value: null,
    clustered: Boolean(clusterMatch),
    resolved: false,
    referenceId: lookupId,
    referenceType: clusterMatch ? 'cluster' : 'direct',
  };
}

async function readData(filePath) {
  try {
    const allRows = [];
    let totalRows = 0;
    let invalidDateCount = 0;
    let missingValueCount = 0;
    const errors = [];

    // Helper to log errors (limit sample size)
    const logError = (msg) => {
      if (errors.length < MAX_SAMPLE_ERRORS) errors.push(msg);
    };

    const fileContent = await fs.readFile(filePath, 'utf8');
    const records = parse(fileContent, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    });

    const {
      contractLookup: contractValueLookup,
      aliasMap: clusterAliasMap,
      projectLookup: projectValueLookup,
    } = buildContractValueMap(records);
    const clusterStats = {
      budgetResolved: 0,
      budgetUnresolved: 0,
      costResolved: 0,
      costUnresolved: 0,
      unresolvedIds: new Set(),
      mycaBudgetResolved: 0,
      mycaBudgetUnresolved: 0,
      mycaCostResolved: 0,
      mycaCostUnresolved: 0,
    };

    // Iterate parsed records (rows)
    for (const row of records) {
      totalRows++;
      const lineNum = totalRows + 1; // Account for header

      const budgetResult = resolveFinancialValue(
        row.ApprovedBudgetForContract,
        row.ContractId,
        contractValueLookup,
        clusterAliasMap,
        'budget',
        projectValueLookup
      );
      if (budgetResult.referenceType === 'myca') {
        if (budgetResult.resolved) {
          clusterStats.mycaBudgetResolved++;
        } else {
          clusterStats.mycaBudgetUnresolved++;
        }
      } else if (budgetResult.clustered) {
        if (budgetResult.resolved) {
          clusterStats.budgetResolved++;
        } else {
          clusterStats.budgetUnresolved++;
          if (budgetResult.referenceId) {
            clusterStats.unresolvedIds.add(budgetResult.referenceId);
          }
        }
      }
      // Use null for unresolved values so we can exclude them from numeric aggregates
      row.ApprovedBudgetForContract = budgetResult.value ?? null;

      const costResult = resolveFinancialValue(
        row.ContractCost,
        row.ContractId,
        contractValueLookup,
        clusterAliasMap,
        'cost',
        projectValueLookup
      );
      if (costResult.referenceType === 'myca') {
        if (costResult.resolved) {
          clusterStats.mycaCostResolved++;
        } else {
          clusterStats.mycaCostUnresolved++;
        }
      } else if (costResult.clustered) {
        if (costResult.resolved) {
          clusterStats.costResolved++;
        } else {
          clusterStats.costUnresolved++;
          if (costResult.referenceId) {
            clusterStats.unresolvedIds.add(costResult.referenceId);
          }
        }
      }
      row.ContractCost = costResult.value ?? null;

      // Validate required fields
      if (!row.StartDate || !row.ProjectId || !row.ProjectName) {
        missingValueCount++;
        logError(`Row ${lineNum}: Missing required values`);
        continue;
      }

      // Validate date format and value
      if (!isValidDate(row.StartDate)) {
        invalidDateCount++;
        logError(`Row ${lineNum}: Invalid date '${row.StartDate}'`);
        continue;
      }

      // Filter for years using constants
      const year = parseInt(row.StartDate.split('-')[0]);
      if (year >= YEAR_FILTER_START && year <= YEAR_FILTER_END) {
        allRows.push(row);
      }
    }

    // Display validation results only if there are errors
    const totalErrors = invalidDateCount + missingValueCount;
    if (totalErrors > 0) {
      console.log(`\nValidation Results:`);
      console.log(
        `  - Invalid dates detected: ${invalidDateCount.toLocaleString()}`
      );
      console.log(
        `  - Missing values detected: ${missingValueCount.toLocaleString()}`
      );
      console.log(`  - Total errors: ${totalErrors.toLocaleString()}`);

      if (errors.length > 0) {
        console.log(
          `\nSample errors (first ${Math.min(MAX_SAMPLE_ERRORS, errors.length)}):`
        );
        errors.forEach((err) => console.log(`  ${err}`));
      }
      console.log(''); // Empty line for spacing
    }

    // Calculate provincial averages for lat/long imputation
    const provincialAverages = {};
    allRows.forEach((row) => {
      const province = row.Province;
      const lat = parseFloat(row.ProjectLatitude);
      const long = parseFloat(row.ProjectLongitude);

      if (province && !isNaN(lat) && !isNaN(long)) {
        if (!provincialAverages[province]) {
          provincialAverages[province] = {
            latSum: 0,
            longSum: 0,
            count: 0,
          };
        }
        provincialAverages[province].latSum += lat;
        provincialAverages[province].longSum += long;
        provincialAverages[province].count++;
      }
    });

    // Convert sums to averages
    for (const province in provincialAverages) {
      const { latSum, longSum, count } = provincialAverages[province];
      provincialAverages[province] = {
        avgLat: latSum / count,
        avgLong: longSum / count,
      };
    }

    // Clean data and compute derived fields
    let imputedCount = 0;
    const processedRows = allRows.map((row) => {
      // Convert financial fields to numbers (we previously normalized)
      const approvedBudget = Number.isFinite(row.ApprovedBudgetForContract)
        ? row.ApprovedBudgetForContract
        : null;
      const contractCost = Number.isFinite(row.ContractCost)
        ? row.ContractCost
        : null;

      // Impute missing lat/long with provincial averages
      let lat = parseFloat(row.ProjectLatitude);
      let long = parseFloat(row.ProjectLongitude);

      if ((isNaN(lat) || isNaN(long)) && provincialAverages[row.Province]) {
        lat = provincialAverages[row.Province].avgLat;
        long = provincialAverages[row.Province].avgLong;
        imputedCount++;
      }

      // Set to null if still NaN after imputation attempt
      lat = Number.isFinite(lat) ? lat : null;
      long = Number.isFinite(long) ? long : null;

      // Calculate derived fields
      const costSavings =
        approvedBudget !== null && contractCost !== null
          ? approvedBudget - contractCost
          : null;
      // Use StartDate as fallback if ActualCompletionDate is missing
      const completionDate = isValidDate(row.ActualCompletionDate)
        ? row.ActualCompletionDate
        : row.StartDate;
      const delayDays =
        isValidDate(row.StartDate) && isValidDate(completionDate)
          ? Math.floor(
              (new Date(completionDate) - new Date(row.StartDate)) /
                (1000 * 60 * 60 * 24)
            )
          : 0;

      return {
        ...row,
        ApprovedBudgetForContract: approvedBudget,
        ContractCost: contractCost,
        ProjectLatitude: lat,
        ProjectLongitude: long,
        CostSavings: costSavings,
        CompletionDelayDays: delayDays,
      };
    });

    // Log data cleaning summary
    if (imputedCount > 0) {
      console.log(
        `Data cleaning: ${imputedCount.toLocaleString()} rows had missing lat/long imputed with provincial averages`
      );
    }

    const totalClusterResolved =
      clusterStats.budgetResolved + clusterStats.costResolved;
    const totalClusterUnresolved =
      clusterStats.budgetUnresolved + clusterStats.costUnresolved;
    if (totalClusterUnresolved > 0) {
      console.log(
        `Clustered budget handling: ${totalClusterResolved.toLocaleString()} references resolved, ${totalClusterUnresolved.toLocaleString()} unresolved`
      );
      if (clusterStats.unresolvedIds.size > 0) {
        console.log(
          `  Unresolved Contract IDs: ${Array.from(
            clusterStats.unresolvedIds
          ).join(', ')}`
        );
      }
    }

    const totalMycaResolved =
      clusterStats.mycaBudgetResolved + clusterStats.mycaCostResolved;
    const totalMycaUnresolved =
      clusterStats.mycaBudgetUnresolved + clusterStats.mycaCostUnresolved;
    // Only display MYCA reference logs when there are unresolved references, to reduce noise
    if (totalMycaUnresolved > 0) {
      console.log(
        `MYCA references: ${totalMycaResolved.toLocaleString()} resolved, ${totalMycaUnresolved.toLocaleString()} unresolved`
      );
    }

    console.log(
      `Processing dataset... (${totalRows.toLocaleString()} rows loaded, ${processedRows.length.toLocaleString()} filtered for ${YEAR_FILTER_START}-${YEAR_FILTER_END})\n`
    );

    return processedRows;
  } catch (err) {
    if (err.code === 'ENOENT') {
      console.error(`\nError reading file: ${err.message}`);
      process.exit(1);
    } else {
      console.error(`\nError parsing CSV: ${err.message}`);
      process.exit(1);
    }
  }
}

// Calculate median of an array
function calculateMedian(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

// Generate Report 1: Regional Flood Mitigation Efficiency Summary
async function generateReport1(data) {
  // Group data by MainIsland and Region
  const groupedData = {};

  data.forEach((row) => {
    const mainIsland = row.MainIsland;
    const region = row.Region;
    const key = `${mainIsland}|${region}`;

    if (!groupedData[key]) {
      groupedData[key] = {
        mainIsland,
        region,
        approvedBudgets: [],
        costSavings: [],
        delayDays: [],
        delaysOver30: 0,
        totalProjects: 0,
      };
    }

    const approvedBudget = Number.isFinite(row.ApprovedBudgetForContract)
      ? row.ApprovedBudgetForContract
      : null;
    const costSavings = Number.isFinite(row.CostSavings)
      ? row.CostSavings
      : null;
    const delayDays = Number.isFinite(row.CompletionDelayDays)
      ? row.CompletionDelayDays
      : 0;

    if (approvedBudget !== null)
      groupedData[key].approvedBudgets.push(approvedBudget);
    if (costSavings !== null) groupedData[key].costSavings.push(costSavings);
    groupedData[key].delayDays.push(delayDays);
    groupedData[key].totalProjects++;

    if (delayDays > DELAY_DAYS_THRESHOLD) {
      groupedData[key].delaysOver30++;
    }
  });

  // Calculate aggregates and efficiency score
  const reportData = Object.values(groupedData).map((group) => {
    const totalApprovedBudget = group.approvedBudgets.reduce(
      (sum, val) => sum + val,
      0
    );
    const medianCostSavings = calculateMedian(group.costSavings);
    const avgDelayDays =
      group.delayDays.reduce((sum, val) => sum + val, 0) /
      group.delayDays.length;
    const percentDelaysOver30 =
      (group.delaysOver30 / group.totalProjects) * PERCENT_SCALE;

    // Efficiency Score: (median savings / average delay) * 100, normalized to 0-100
    let efficiencyScore = 0;
    if (avgDelayDays > 0) {
      const rawScore = (medianCostSavings / avgDelayDays) * PERCENT_SCALE;
      // Normalize to 0-100 scale using min-max normalization
      // This will be relative to the max score in the dataset
      efficiencyScore = rawScore;
    }

    return {
      MainIsland: group.mainIsland,
      Region: group.region,
      TotalApprovedBudget: totalApprovedBudget,
      MedianCostSavings: medianCostSavings,
      AvgCompletionDelayDays: avgDelayDays,
      PercentDelaysOver30Days: percentDelaysOver30,
      EfficiencyScore: efficiencyScore,
    };
  });

  // Normalize efficiency scores to 0-100 range
  const maxScore = Math.max(...reportData.map((r) => r.EfficiencyScore));
  const minScore = Math.min(...reportData.map((r) => r.EfficiencyScore));

  if (maxScore > minScore) {
    reportData.forEach((row) => {
      row.EfficiencyScore =
        ((row.EfficiencyScore - minScore) / (maxScore - minScore)) *
        PERCENT_SCALE;
    });
  } else {
    // If all scores are the same, normalize to 100 if non-zero, otherwise 0.
    reportData.forEach((row) => {
      row.EfficiencyScore = maxScore > 0 ? 100 : 0;
    });
  }

  // Sort by EfficiencyScore descending
  reportData.sort((a, b) => b.EfficiencyScore - a.EfficiencyScore);

  // Convert to CSV
  const csvHeader =
    'Region,MainIsland,TotalApprovedBudget,MedianCostSavings,AvgCompletionDelayDays,PercentDelaysOver30Days,EfficiencyScore';
  const csvRows = reportData.map(
    (row) =>
      `${row.Region},${row.MainIsland},${row.TotalApprovedBudget.toFixed(2)},${row.MedianCostSavings.toFixed(2)},${row.AvgCompletionDelayDays.toFixed(2)},${row.PercentDelaysOver30Days.toFixed(2)},${row.EfficiencyScore.toFixed(2)}`
  );
  const csvContent = [csvHeader, ...csvRows].join('\n');

  // Write to file
  const outputFile = 'report1_regional_summary.csv';
  try {
    await fs.writeFile(outputFile, csvContent, 'utf8');
  } catch (err) {
    console.error(
      `\nError: Failed to save Report 1 to '${outputFile}'. ${err.message}`
    );
    process.exit(1);
  }

  return reportData;
}

// Generate Report 2: Top Contractors Performance Ranking
async function generateReport2(data) {
  // Group data by Contractor
  const groupedData = {};

  data.forEach((row) => {
    const contractor = row.Contractor;
    if (!contractor) return; // Skip if no contractor

    if (!groupedData[contractor]) {
      groupedData[contractor] = {
        contractor,
        projectCount: 0,
        totalContractCost: 0,
        totalCostSavings: 0,
        delayDays: [],
      };
    }

    const contractCost = Number.isFinite(row.ContractCost)
      ? row.ContractCost
      : 0;
    const costSavings = Number.isFinite(row.CostSavings) ? row.CostSavings : 0;
    const delayDays = row.CompletionDelayDays || 0;

    groupedData[contractor].projectCount++;
    groupedData[contractor].totalContractCost += contractCost;
    groupedData[contractor].totalCostSavings += costSavings;
    groupedData[contractor].delayDays.push(delayDays);
  });

  // Filter contractors with >= 5 projects and calculate metrics
  const reportData = Object.values(groupedData)
    .filter((group) => group.projectCount >= MIN_PROJECT_COUNT)
    .map((group) => {
      const avgDelayDays =
        group.delayDays.reduce((sum, val) => sum + val, 0) /
        group.delayDays.length;

      // Reliability Index: (1 - (avg delay / BASELINE_DELAY_DAYS)) * (total savings / total cost) * 100
      let reliabilityIndex = 0;
      if (group.totalContractCost > 0) {
        const delayFactor = Math.max(0, 1 - avgDelayDays / BASELINE_DELAY_DAYS);
        const savingsRatio = Math.max(
          0,
          group.totalCostSavings / group.totalContractCost
        );
        reliabilityIndex = Math.min(
          MAX_PERCENT,
          delayFactor * savingsRatio * PERCENT_SCALE
        );
      }

      const riskFlag =
        reliabilityIndex < HIGH_RISK_THRESHOLD ? 'High Risk' : 'Low Risk';

      return {
        Contractor: group.contractor,
        TotalContractCost: group.totalContractCost,
        NumProjects: group.projectCount,
        AvgCompletionDelayDays: avgDelayDays,
        TotalCostSavings: group.totalCostSavings,
        ReliabilityIndex: reliabilityIndex,
        RiskFlag: riskFlag,
      };
    });

  // Sort by TotalContractCost descending and take top contractors
  reportData.sort((a, b) => b.TotalContractCost - a.TotalContractCost);
  const topContractors = reportData.slice(0, TOP_CONTRACTORS_LIMIT);

  // Convert to CSV
  const csvHeader =
    'Rank,Contractor,TotalCost,NumProjects,AvgDelay,TotalSavings,ReliabilityIndex,RiskFlag';
  const csvRows = topContractors.map(
    (row, index) =>
      `${index + 1},"${row.Contractor}",${row.TotalContractCost.toFixed(
        2
      )},${row.NumProjects},${row.AvgCompletionDelayDays.toFixed(
        2
      )},${row.TotalCostSavings.toFixed(2)},${row.ReliabilityIndex.toFixed(
        2
      )},"${row.RiskFlag}"`
  );
  const csvContent = [csvHeader, ...csvRows].join('\n');

  // Write to file
  const outputFile = 'report2_contractor_ranking.csv';
  try {
    await fs.writeFile(outputFile, csvContent, 'utf8');
  } catch (err) {
    console.error(
      `\nError: Failed to save Report 2 to '${outputFile}'. ${err.message}`
    );
    process.exit(1);
  }

  return topContractors;
}

// Generate Report 3: Annual Project Type Cost Overrun Trends
async function generateReport3(data) {
  const groupedData = {};

  // Group data by FundingYear and TypeOfWork
  data.forEach((row) => {
    const fundingYear = row.FundingYear;
    const typeOfWork = row.TypeOfWork;

    // Skip if missing required fields
    if (!fundingYear || !typeOfWork) return;

    // Create a composite key: "Year|TypeOfWork"
    const key = `${fundingYear}|${typeOfWork}`;

    // Initialize group if it doesn't exist
    if (!groupedData[key]) {
      groupedData[key] = {
        fundingYear,
        typeOfWork,
        totalProjects: 0,
        costSavings: [], // Array to store all cost savings for averaging
      };
    }

    // Add project data to the group
    const costSavings = Number.isFinite(row.CostSavings)
      ? row.CostSavings
      : null;
    groupedData[key].totalProjects++;
    if (costSavings !== null) groupedData[key].costSavings.push(costSavings);
  });

  // Calculate metrics for each group
  const reportData = Object.values(groupedData).map((group) => {
    const totalProjects = group.totalProjects;

    // Calculate average cost savings
    const costSavingsSum = group.costSavings.reduce((sum, val) => sum + val, 0);
    const costSavingsCount = group.costSavings.length;
    const avgCostSavings =
      costSavingsCount > 0 ? costSavingsSum / costSavingsCount : 0;

    // Calculate overrun rate (% of projects with negative savings among those with values)
    const projectsWithOverrun = group.costSavings.filter(
      (savings) => savings < 0
    ).length;
    const overrunRate =
      costSavingsCount > 0
        ? (projectsWithOverrun / costSavingsCount) * PERCENT_SCALE
        : 0;

    return {
      FundingYear: group.fundingYear,
      TypeOfWork: group.typeOfWork,
      TotalProjects: totalProjects,
      AvgCostSavings: avgCostSavings,
      OverrunRate: overrunRate,
      YoYChange: 0, // Will be calculated in next step
    };
  });

  // Sort by FundingYear and AvgCostSavings
  reportData.sort((a, b) => {
    if (a.FundingYear !== b.FundingYear) {
      return parseInt(a.FundingYear) - parseInt(b.FundingYear);
    }
    if (a.TypeOfWork !== b.TypeOfWork) {
      return a.TypeOfWork.localeCompare(b.TypeOfWork);
    }
    return b.AvgCostSavings - a.AvgCostSavings;
  });

  // Calculate year-over-year changes (compared to 2021 baseline)
  // First, create a map of 2021 baseline values by TypeOfWork
  const baseline2021 = {};
  reportData.forEach((row) => {
    if (String(row.FundingYear) === String(YOY_BASELINE_YEAR)) {
      baseline2021[row.TypeOfWork] = row.AvgCostSavings;
    }
  });

  // Now calculate YoY change for each row
  reportData.forEach((row) => {
    const baselineValue = baseline2021[row.TypeOfWork];

    if (String(row.FundingYear) === String(YOY_BASELINE_YEAR)) {
      // 2021 is the baseline, so change is 0%
      row.YoYChange = 0;
    } else if (baselineValue !== undefined && baselineValue !== 0) {
      // Calculate % change from baseline
      row.YoYChange =
        ((row.AvgCostSavings - baselineValue) / baselineValue) * PERCENT_SCALE;
    } else {
      // No baseline available or baseline is zero
      row.YoYChange = null;
    }
  });

  // Format and export to CSV
  const csvHeader =
    'FundingYear,TypeOfWork,TotalProjects,AvgCostSavings,OverrunRate,YoYChangeFromBaseline';
  const csvRows = reportData.map((row) => {
    const yoyChange = row.YoYChange !== null ? row.YoYChange.toFixed(2) : 'N/A';
    return `${row.FundingYear},"${row.TypeOfWork}",${row.TotalProjects},${row.AvgCostSavings.toFixed(2)},${row.OverrunRate.toFixed(2)},${yoyChange}`;
  });
  const csvContent = [csvHeader, ...csvRows].join('\n');
  // Write to file
  const outputFile = 'report3_annual_trends.csv';
  try {
    await fs.writeFile(outputFile, csvContent, 'utf8');
  } catch (err) {
    console.error(
      `\nError: Failed to save Report 3 to '${outputFile}'. ${err.message}`
    );
    process.exit(1);
  }

  return reportData;
}

// Generate summary.json with aggregated statistics
async function generateSummaryJson(
  data,
  report1Data,
  report2Data,
  report3Data
) {
  // Calculate total projects
  const totalProjects = data.length;

  // Calculate unique contractors
  const uniqueContractors = new Set();
  data.forEach((row) => {
    if (row.Contractor) uniqueContractors.add(row.Contractor);
  });
  const totalContractors = uniqueContractors.size;

  // Calculate unique provinces
  const uniqueProvinces = new Set();
  data.forEach((row) => {
    if (row.Province) uniqueProvinces.add(row.Province);
  });
  const totalProvinces = uniqueProvinces.size;

  // Calculate global average delay
  const delaySum = data.reduce((sum, row) => {
    const delay = Number.isFinite(row.CompletionDelayDays)
      ? row.CompletionDelayDays
      : 0;
    return sum + delay;
  }, 0);
  const globalAverageDelay = data.length > 0 ? delaySum / data.length : 0;

  // Calculate total savings
  const totalSavings = data.reduce((sum, row) => {
    const savings = Number.isFinite(row.CostSavings) ? row.CostSavings : 0;
    return sum + savings;
  }, 0);

  // Get top region by efficiency (from Report 1)
  const topRegion =
    report1Data.length > 0
      ? {
          region: report1Data[0].Region,
          mainIsland: report1Data[0].MainIsland,
          efficiencyScore: report1Data[0].EfficiencyScore,
        }
      : null;

  // Get top contractor (from Report 2)
  const topContractor =
    report2Data.length > 0
      ? {
          name: report2Data[0].Contractor,
          totalCost: report2Data[0].TotalContractCost,
          reliabilityIndex: report2Data[0].ReliabilityIndex,
        }
      : null;

  // Get most common project type
  const projectTypeCounts = {};
  data.forEach((row) => {
    if (row.TypeOfWork) {
      projectTypeCounts[row.TypeOfWork] =
        (projectTypeCounts[row.TypeOfWork] || 0) + 1;
    }
  });
  const mostCommonProjectType =
    Object.keys(projectTypeCounts).length > 0
      ? Object.entries(projectTypeCounts).sort((a, b) => b[1] - a[1])[0][0]
      : null;

  // Build summary object
  const summary = {
    datasetSummary: {
      totalProjects,
      totalContractors,
      totalProvinces,
      yearRange: `${YEAR_FILTER_START}-${YEAR_FILTER_END}`,
      mostCommonProjectType,
    },
    financialSummary: {
      totalSavings: parseFloat(totalSavings.toFixed(2)),
      averageSavingsPerProject: parseFloat(
        totalProjects > 0 ? (totalSavings / totalProjects).toFixed(2) : 0
      ),
    },
    performanceSummary: {
      globalAverageDelay: parseFloat(globalAverageDelay.toFixed(2)),
      projectsWithDelaysOver30Days: data.filter(
        (row) =>
          Number.isFinite(row.CompletionDelayDays) &&
          row.CompletionDelayDays > DELAY_DAYS_THRESHOLD
      ).length,
    },
    topPerformers: {
      topRegion,
      topContractor,
    },
    reportMetadata: {
      generatedAt: new Date().toISOString(),
      report1Records: report1Data.length,
      report2Records: report2Data.length,
      report3Records: report3Data.length,
    },
  };

  // Write to file
  const outputFile = 'summary.json';
  try {
    await fs.writeFile(outputFile, JSON.stringify(summary, null, 2), 'utf8');
    console.log(`Summary Stats (${outputFile}):`);
    console.log(JSON.stringify(summary) + '\n');
  } catch (err) {
    console.error(
      `\nError: Failed to save summary to '${outputFile}'. ${err.message}`
    );
    process.exit(1);
  }

  return summary;
}

// Display Report 1
function displayReport1(reportData) {
  console.log('Report 1: Regional Flood Mitigation Efficiency Summary\n');
  console.log('Regional Flood Mitigation Efficiency Summary');
  console.log(`(Filtered: ${YEAR_FILTER_START}-${YEAR_FILTER_END} Projects)\n`);
  console.log(
    '| Region                           | MainIsland | TotalBudget       | MedianSavings | AvgDelay | HighDelayPct | EfficiencyScore |'
  );
  console.log(
    '|----------------------------------|------------|-------------------|---------------|----------|--------------|-----------------|'
  );

  reportData.forEach((row) => {
    const region = row.Region.padEnd(32);
    const island = row.MainIsland.padEnd(10);
    const budget = row.TotalApprovedBudget.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).padEnd(17);
    const savings = row.MedianCostSavings.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).padEnd(13);
    const delay = row.AvgCompletionDelayDays.toFixed(1).padEnd(8);
    const pct = row.PercentDelaysOver30Days.toFixed(2).padEnd(12);
    const score = row.EfficiencyScore.toFixed(2).padEnd(15);

    console.log(
      `| ${region} | ${island} | ${budget} | ${savings} | ${delay} | ${pct} | ${score} |`
    );
  });

  console.log(`\n(Full table exported to report1_regional_summary.csv)\n`);
}

// Display Report 2
function displayReport2(reportData) {
  console.log('Report 2: Top Contractors Performance Ranking\n');
  console.log('Top Contractors Performance Ranking');
  console.log(
    `(Top ${TOP_CONTRACTORS_LIMIT} by TotalCost, >=${MIN_PROJECT_COUNT} Projects)\n`
  );
  console.log(
    '| Rank | Contractor                                      | TotalCost         | NumProjects | AvgDelay | TotalSavings      | ReliabilityIndex | RiskFlag  |'
  );
  console.log(
    '|------|-------------------------------------------------|-------------------|-------------|----------|-------------------|------------------|-----------|'
  );

  reportData.forEach((row, index) => {
    const rank = (index + 1).toString().padEnd(4);
    const contractor = (
      row.Contractor.length > 47
        ? row.Contractor.substring(0, 44) + '...'
        : row.Contractor
    ).padEnd(47);
    const cost = row.TotalContractCost.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).padEnd(17);
    const projects = row.NumProjects.toString().padEnd(11);
    const delay = row.AvgCompletionDelayDays.toFixed(1).padEnd(8);
    const savings = row.TotalCostSavings.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).padEnd(17);
    const reliability = row.ReliabilityIndex.toFixed(2).padEnd(16);
    const risk = row.RiskFlag.padEnd(9);

    console.log(
      `| ${rank} | ${contractor} | ${cost} | ${projects} | ${delay} | ${savings} | ${reliability} | ${risk} |`
    );
  });

  console.log(`\n(Full table exported to report2_contractor_ranking.csv)\n`);
}

// Display Report 3
function displayReport3(reportData) {
  console.log('Report 3: Annual Project Type Cost Overrun Trends\n');
  console.log('Annual Project Type Cost Overrun Trends');
  console.log('(Grouped by FundingYear and TypeOfWork)\n');
  console.log(
    '| FundingYear | TypeOfWork                                    | TotalProjects | AvgSavings     | OverrunRate | YoYChange |'
  );
  console.log(
    '|-------------|-----------------------------------------------|---------------|----------------|-------------|-----------|'
  );

  reportData.forEach((row) => {
    const year = row.FundingYear.padEnd(11);
    const typeOfWork = (
      row.TypeOfWork.length > 45
        ? row.TypeOfWork.substring(0, 42) + '...'
        : row.TypeOfWork
    ).padEnd(45);
    const projects = row.TotalProjects.toString().padEnd(13);
    const avgSavings = row.AvgCostSavings.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).padEnd(14);
    const overrunRate = row.OverrunRate.toFixed(2).padEnd(11);
    const yoyChange =
      row.YoYChange !== null
        ? row.YoYChange.toFixed(2).padEnd(9)
        : 'N/A'.padEnd(9);

    console.log(
      `| ${year} | ${typeOfWork} | ${projects} | ${avgSavings} | ${overrunRate} | ${yoyChange} |`
    );
  });

  console.log(`\n(Full table exported to report3_annual_trends.csv)\n`);
}

async function showMenu() {
  let loadedData = null;

  while (true) {
    console.log('Select Language Implementation:');
    console.log('[1] Load the file');
    console.log('[2] Generate Reports\n');

    const choice = await rl.question('Enter Choice: ');

    switch (choice.trim()) {
      case '1':
        loadedData = await readData(CSV_FILE);
        if (!loadedData) {
          rl.close();
          process.exit(1);
        }
        break;

      case '2':
        if (!loadedData) {
          console.log('Error: Please load the file first (option 1)\n');
        } else {
          // Generate all reports
          console.log('\nGenerating Reports...');
          const report1Data = await generateReport1(loadedData);
          const report2Data = await generateReport2(loadedData);
          const report3Data = await generateReport3(loadedData);
          console.log('Outputs saved to individual files...\n');

          // Display all reports
          displayReport1(report1Data);
          displayReport2(report2Data);
          displayReport3(report3Data);

          // Generate and display summary JSON after reports
          await generateSummaryJson(
            loadedData,
            report1Data,
            report2Data,
            report3Data
          );

          rl.close();
          return;
        }
        break;

      default:
        console.log('Invalid choice. Please try again.\n');
        break;
    }
  }
}

showMenu();
