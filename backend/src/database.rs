use anyhow::{Context, Result};
use sqlx::{Connection, PgConnection};

pub async fn run_command(command: &str) -> Result<()> {
    let _ = dotenvy::dotenv();
    let url = std::env::var("DATABASE_URL").context("DATABASE_URL is required")?;
    let mut conn = PgConnection::connect(&url).await?;
    match command {
        "migrate" => sqlx::migrate!("./migrations").run(&mut conn).await?,
        "seed" => {
            let mut tx = conn.begin().await?;
            sqlx::query("LOCK TABLE admin IN SHARE ROW EXCLUSIVE MODE")
                .execute(&mut *tx)
                .await?;
            sqlx::query("INSERT INTO admin (password) SELECT 'admin' WHERE NOT EXISTS (SELECT 1 FROM admin)")
                .execute(&mut *tx)
                .await?;
            tx.commit().await?;
        }
        _ => anyhow::bail!("Unknown command: {command}"),
    }
    conn.close().await?;
    Ok(())
}
