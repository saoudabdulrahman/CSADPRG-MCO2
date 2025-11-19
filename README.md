# MAJOR COURSE OUTPUT #2: DATA ANALYSIS PIPELINE FOR FLOOD CONTROL PROJECTS

## INTRODUCTION

This major course output presents the development of a Data Analysis Pipeline that demonstrates fundamental concepts in programming paradigms and data processing. The application is designed to ingest a real-world CSV dataset on DPWH flood control projects, perform preprocessing, and generate three tabular reports to facilitate analysis of infrastructure trends, financial efficiencies, and performance metrics. **A key component of this project is the use of libraries or packages to process the data.**

## PROJECT OVERVIEW

### About the Dataset

The `dpwh_flood_control_projects.csv` dataset contains over 9,800 rows of real-world flood mitigation infrastructure projects from the Department of Public Works and Highways (DPWH) in the Philippines. The dataset includes:

- Project identification and location data (Region, Province, Municipality)
- Financial information (Approved Budget, Contract Cost)
- Contractor details
- Project timelines (Start Date, Completion Date)
- Project types and classifications
- Geographic coordinates

### Implementation Language: JavaScript

This implementation leverages JavaScript (Node.js) with the following paradigms:

- **Procedural Programming**: Sequential data processing steps
- **Asynchronous Programming**: Non-blocking I/O operations for file handling
- **Functional Programming**: Array methods for data transformation and aggregation

### Key Features

- **Data Validation**: Comprehensive validation of dates, financial values, and data integrity
- **Derived Metrics**: Automatic calculation of cost savings and completion delays
- **Statistical Analysis**: Median, average, and trend calculations across multiple dimensions
- **Performance Scoring**: Custom efficiency and reliability indices
- **Alias Resolution**: Intelligent handling of clustered contracts and MYCA projects
- **Year-over-Year Analysis**: Trend tracking across fiscal years

## FUNCTIONAL SPECIFICATIONS

### MANAGING DATA INGESTION

| REQ #    | DETAILS                                                                                                                                                                                                                                          |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| REQ-0001 | Provision to read the CSV file dpwh_flood_control_projects.csv containing 9,800+ rows of flood mitigation projects.                                                                                                                              |
| REQ-0002 | Provision to perform basic validation: Log total row count and detect/parse errors (e.g., invalid dates or missing values).                                                                                                                      |
| REQ-0003 | Provision to filter projects from 2021-2023 (exclude 2024 entries for analysis stability).                                                                                                                                                       |
| REQ-0004 | Provision to compute derived fields: <ul><li>CostSavings = ApprovedBudgetForContract - ContractCost;</li><li>CompletionDelayDays = days between StartDate and ActualCompletionDate (positive if delayed).</li></ul>                              |
| REQ-0005 | Provision to clean data uniformly: <ul><li>Convert financial fields to floats (PHP);</li><li>parse dates or use date data types when possible;</li><li>impute or filter incomplete rows (e.g., null lat/long via provincial averages).</li></ul> |

### MANAGING REPORT GENERATION

| REQ #    | DETAILS                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-0006 | Provision to generate Report 1: Regional Flood Mitigation Efficiency Summary. This table will have the following columns: <ul><li>aggregate total ApprovedBudgetForContract,</li><li>median CostSavings,</li><li>average CompletionDelayDays, and</li><li>percentage of projects with delays >30 days by Region and MainIsland.</li></ul><br>Include "Efficiency Score", which is computed as:<br>(median savings / average delay) \* 100, normalized to 0-100.<br><br>Output as sorted CSV (descending by EfficiencyScore). |
| REQ-0007 | Provision to generate Report 2: Top Contractors Performance Ranking. Rank top 15 Contractors by total ContractCost (descending, filter >=5 projects), with columns for the following: <ul><li>number of projects,</li><li>average CompletionDelayDays,</li><li>total CostSavings,</li><li>"Reliability Index", which is computed as (1 - (avg delay / 90)) _ (total savings / total cost) _ 100 (capped at 100). Flag <50 as "High Risk".</li></ul><br>Output as sorted CSV.                                                 |
| REQ-0008 | Provision to generate Report 3: Annual Project Type Cost Overrun Trends. Group by FundingYear and TypeOfWork, computing the following: <ul><li>total projects</li><li>average CostSavings (negative if overrun)</li><li>overrun rate (% with negative savings)</li><li>year-over-year % change in average savings (2021 baseline).</li></ul><br>Output as sorted CSV (ascending by year, descending by AvgSavings).                                                                                                          |
| REQ-0009 | Provision to produce a summary.json aggregating key stats across reports (e.g., total number of projects, total number of contractors, total provinces with projects, global average delay, total savings).                                                                                                                                                                                                                                                                                                                  |

## TECHNICAL SPECIFICATION

| REQ #    | DETAILS                                                                                                                                                                                                  |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ-0010 | Application should be developed / built on the following programming languages: ● R ● JavaScript ● Kotlin ● Rust                                                                                         |
| REQ-0011 | Provision for output standardization: Generate identical CSV files for each report (comma-formatted numbers, rounded to 2 decimals); one run command per language (e.g., Rscript main.R, node index.js). |

## GETTING STARTED

### Prerequisites

- **Node.js** (version 16.x or higher)
- **npm** (Node Package Manager)

### Installation

1. Clone or download this repository
2. Navigate to the project directory
3. Install dependencies:

```bash
npm install
```

### Dependencies

The project uses the following npm packages:

- **csv-parse** (v6.1.0): High-performance CSV parser for data ingestion
- **eslint** (v9.39.1): Code quality and style linting
- **prettier** (v3.6.2): Code formatting

### Running the Application

Execute the pipeline using:

```bash
npm start
```

Or directly with Node:

```bash
node MCO2_3_JavaScript.js
```

The application will:

1. Load and validate the CSV dataset
2. Process and clean the data
3. Generate three analytical reports
4. Create a summary JSON file with aggregate statistics

### Output Files

The pipeline generates the following files:

- `report1_regional_summary.csv` - Regional flood mitigation efficiency analysis
- `report2_contractor_ranking.csv` - Top contractors performance metrics
- `report3_annual_trends.csv` - Year-over-year cost and efficiency trends
- `summary.json` - Aggregated statistics across all reports

## PROJECT STRUCTURE

```
JavaScript/
├── MCO2_3_JavaScript.js                    # Main application file
├── dpwh_flood_control_projects.csv         # Source dataset (9,800+ rows)
├── package.json                            # Project dependencies and scripts
├── eslint.config.mjs                       # ESLint configuration
├── LICENSE                                 # MIT License
├── README.md                               # This file
├── report1_regional_summary.csv            # Generated output
├── report2_contractor_ranking.csv          # Generated output
├── report3_annual_trends.csv               # Generated output
└── summary.json                            # Generated output
```

## DATA PROCESSING WORKFLOW

### Phase 1: Data Ingestion and Validation

1. Read CSV file using `csv-parse` library
2. Log total row count and validate data integrity
3. Detect parsing errors and invalid entries
4. Validate date formats and financial values

### Phase 2: Data Cleaning and Transformation

1. Filter projects by fiscal year (2021-2023)
2. Convert financial fields to proper numeric types
3. Parse and validate date fields
4. Handle missing or incomplete data
5. Resolve contract aliases and clustered projects

### Phase 3: Derived Field Calculation

1. **Cost Savings**: `ApprovedBudgetForContract - ContractCost`
2. **Completion Delay**: Days between Start Date and Actual Completion Date
3. **Efficiency Score**: Normalized metric based on savings vs. delays
4. **Reliability Index**: Contractor performance composite score

### Phase 4: Report Generation

1. **Regional Analysis**: Aggregate by Region and MainIsland
2. **Contractor Ranking**: Filter and rank by performance metrics
3. **Trend Analysis**: Year-over-year comparisons by project type
4. Export results to standardized CSV format

## REPORT SPECIFICATIONS

### Report 1: Regional Flood Mitigation Efficiency Summary

**Columns:**

- Region
- MainIsland
- TotalProjects
- TotalApprovedBudget (PHP)
- MedianCostSavings (PHP)
- AvgCompletionDelayDays
- PercentDelayed30Plus (%)
- EfficiencyScore (0-100)

**Sorting:** Descending by EfficiencyScore

### Report 2: Top Contractors Performance Ranking

**Columns:**

- Contractor
- NumberOfProjects
- TotalContractCost (PHP)
- AvgCompletionDelayDays
- TotalCostSavings (PHP)
- ReliabilityIndex (0-100)
- RiskFlag (High Risk if <50)

**Filtering:** Minimum 5 projects, Top 15 contractors
**Sorting:** Descending by TotalContractCost

### Report 3: Annual Project Type Cost Overrun Trends

**Columns:**

- FundingYear
- TypeOfWork
- TotalProjects
- AvgCostSavings (PHP)
- OverrunRate (%)
- YoYChangePercent (% vs. 2021 baseline)

**Sorting:** Ascending by year, Descending by AvgSavings

## ALGORITHM DETAILS

### Efficiency Score Calculation

```
EfficiencyScore = (MedianSavings / AvgDelay) * 100
Normalized to 0-100 range
```

### Reliability Index Calculation

```
ReliabilityIndex = (1 - (AvgDelay / 90)) * (TotalSavings / TotalCost) * 100
Capped at maximum value of 100
Flag as "High Risk" if score < 50
```

### Completion Delay

```
CompletionDelayDays = ActualCompletionDate - StartDate (in days)
Positive value = Project delayed
Negative value = Project completed early
```

## DATA QUALITY FEATURES

- **Date Validation**: Strict format checking (YYYY-MM-DD) and logical date validation
- **Alias Resolution**: Automatically resolves clustered contract IDs and MYCA project IDs
- **Missing Data Handling**: Filters or imputes incomplete records
- **Type Coercion**: Converts strings to appropriate numeric/date types
- **Outlier Detection**: Logs extreme values for manual review

## DEVELOPMENT

### Code Quality

The project includes:

- **ESLint**: For code quality and consistency
- **Prettier**: For automatic code formatting

Run linting:

```bash
npm run lint
```

Run formatting:

```bash
npm run format
```

### Authors

- Saoud Abdulrahman
- Bilanes
- Cruz
- Nicolas

## LICENSE

This project is licensed under the MIT License - see the LICENSE file for details.

## CHECKLIST

- [x] REQ-0001
- [x] REQ-0002
- [x] REQ-0003
- [x] REQ-0004
- [x] REQ-0005
- [x] REQ-0006
- [x] REQ-0007
- [x] REQ-0008
- [x] REQ-0009
- [ ] REQ-0010
- [ ] REQ-0011
