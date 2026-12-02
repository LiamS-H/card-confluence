use anyhow::Result;
use card_confluence_db::{
    autocompletion::autocomplete,
    context::{get_context, get_latest_paths},
    query_parser::parse_query,
};
use datafusion::{
    arrow::array::Array, arrow::util::pretty::pretty_format_batches, logical_expr::col,
    prelude::SessionContext,
};
use object_store::ObjectStore;
use rustyline::completion::{Completer, Pair};
use rustyline::config::Configurer;
use rustyline::error::ReadlineError;
use rustyline::highlight::Highlighter;
use rustyline::hint::Hinter;
use rustyline::validate::Validator;
use rustyline::{Editor, Helper};

use std::io::Write;
use std::{fs::File, sync::Arc};
use tokio::runtime::Handle;

struct QueryHelper {
    ctx: SessionContext,
    handle: Handle,
}

// search is the user text, target is the suggestion
pub fn score_subsequence<A: AsRef<str>, B: AsRef<str>>(search: A, target: B) -> i32 {
    let mut score = 0;
    let mut target_chars = target.as_ref().chars();
    let mut consecutive = 0;
    let mut position = 0;

    if search.as_ref().len() == 0 {
        return 1;
    }

    for q_char in search.as_ref().chars() {
        let mut matched = false;

        while let Some(t_char) = target_chars.next() {
            if q_char.eq_ignore_ascii_case(&t_char) {
                score += 10;

                score += consecutive * 5;

                // Reward matches near the beginning
                if position < 3 {
                    score += 5;
                }

                // Extra bonus for matching the first character
                if position == 0 {
                    score += 10;
                }

                consecutive += 1;
                matched = true;
                break;
            } else {
                consecutive = 0;
            }

            position += 1;
        }

        if !matched {
            return 0;
        }
    }

    score
}

impl Helper for QueryHelper {}

impl Completer for QueryHelper {
    type Candidate = Pair;

    fn complete(
        &self,
        line: &str,
        pos: usize,
        _ctx: &rustyline::Context<'_>,
    ) -> rustyline::Result<(usize, Vec<Pair>)> {
        let suggestions = tokio::task::block_in_place(|| {
            self.handle
                .block_on(async { autocomplete(&self.ctx, line, pos).await })
        });

        let Some(completion) = suggestions else {
            println!("No Completions!");
            return Ok((pos, vec![]));
        };
        let mut matches: Vec<(&String, i32)> = completion
            .options
            .iter()
            .filter_map(|s| {
                let score = score_subsequence(
                    &line[completion.from..completion.to].to_lowercase(),
                    &s.label.to_lowercase(),
                );
                if score == 0 {
                    None
                } else {
                    Some((&s.label, score))
                }
            })
            .collect();

        matches.sort_by_key(|(_, n)| std::cmp::Reverse(*n));
        let matches: Vec<&String> = matches.iter().map(|(s, _)| *s).collect();

        let pairs = matches
            .into_iter()
            .map(|s| Pair {
                display: s.clone(),
                replacement: s.clone(),
            })
            .collect();
        Ok((completion.from, pairs))
    }
}

impl Hinter for QueryHelper {
    type Hint = String;
}

impl Highlighter for QueryHelper {}

impl Validator for QueryHelper {}

pub async fn exec(parquet_store: Arc<dyn ObjectStore>, text: String) -> Result<()> {
    let paths = get_latest_paths(parquet_store.clone()).await?;
    let ctx = get_context(parquet_store, paths).await?;

    let plan = parse_query(&ctx, &text).await?;
    let df = ctx.execute_logical_plan(plan).await?;

    let df = df.select(vec![col("name")])?;

    let batches = df.collect().await?;

    for batch in batches {
        let names = batch
            .column(0)
            .as_any()
            .downcast_ref::<datafusion::arrow::array::StringViewArray>()
            .unwrap();

        for i in 0..names.len() {
            if !names.is_null(i) {
                println!("{}", names.value(i));
            }
        }
    }

    Ok(())
}

pub async fn rustyline_exec(parquet_store: Arc<dyn ObjectStore>) -> Result<()> {
    let paths = get_latest_paths(parquet_store.clone()).await?;
    let ctx = get_context(parquet_store, paths).await?;
    let handle = Handle::current();

    let h = QueryHelper {
        ctx: ctx.clone(),
        handle,
    };

    let mut rl = Editor::new()?;
    rl.set_helper(Some(h));
    rl.set_completion_type(rustyline::CompletionType::Circular);

    let history_path = ".query_history";
    if rl.load_history(history_path).is_err() {
        println!("No previous history.");
    }

    println!("Card Confluence Query TUI");
    println!("Type your query and press Enter. Press Ctrl-C or Ctrl-D to exit.");

    loop {
        let readline = rl.readline(">> ");
        match readline {
            Ok(line) => {
                if line.trim().is_empty() {
                    continue;
                }
                rl.add_history_entry(line.as_str())?;
                rl.save_history(history_path)?;
                let plan = match parse_query(&ctx, &line).await {
                    Ok(plan) => plan,
                    Err(e) => {
                        eprintln!("Parse error: {:?}", e);
                        continue;
                    }
                };
                let df = match ctx.execute_logical_plan(plan).await {
                    Ok(df) => df,
                    Err(e) => {
                        eprintln!("Execution error: {:?}", e);
                        continue;
                    }
                };
                let df = df.select(vec![col("name"), col("mana_cost")])?;
                let explain_df = df.clone().explain(false, true)?;
                let explain_batches = explain_df.collect().await?;
                let formatted_string = pretty_format_batches(&explain_batches).unwrap();

                let mut file = File::create("explain_query_plan.txt").unwrap();
                write!(file, "{}", formatted_string).unwrap();
                if let Err(e) = df.show().await {
                    eprintln!("Error showing results: {:?}", e);
                }
            }
            Err(ReadlineError::Interrupted) => {
                println!("Interrupted");
                break;
            }
            Err(ReadlineError::Eof) => {
                println!("EOF");
                break;
            }
            Err(err) => {
                println!("Error: {:?}", err);
                break;
            }
        }
    }

    Ok(())
}
