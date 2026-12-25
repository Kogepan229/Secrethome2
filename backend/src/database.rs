use anyhow::{Context, Result, ensure};
use sha2::{Digest, Sha256};
use sqlx::{
    Connection, PgConnection,
    migrate::{Migrate, Migrator},
};

const MIGRATIONS_TABLE: &str = "_sqlx_migrations";
const LEGACY_VERSIONS: [(i64, i64); 5] = [
    (0, 1784283767299),
    (1, 1785832502312),
    (2, 1785832585644),
    (3, 1785836012149),
    (4, 1797557372496),
];

pub async fn run_command(command: &str) -> Result<()> {
    let _ = dotenvy::dotenv();
    let url = std::env::var("DATABASE_URL").context("DATABASE_URL is required")?;
    let mut conn = PgConnection::connect(&url).await?;
    match command {
        "migrate" => migrate(&mut conn).await?,
        "seed" => {
            let mut tx = conn.begin().await?;
            sqlx::query("LOCK TABLE admin IN SHARE ROW EXCLUSIVE MODE")
                .execute(&mut *tx)
                .await?;
            sqlx::query("INSERT INTO admin (password) SELECT 'admin' WHERE NOT EXISTS (SELECT 1 FROM admin)")
                .execute(&mut *tx).await?;
            tx.commit().await?;
        }
        _ => anyhow::bail!("Unknown command: {command}"),
    }
    conn.close().await?;
    Ok(())
}

async fn migrate(conn: &mut PgConnection) -> Result<()> {
    let mut migrator = sqlx::migrate!("./migrations");
    // Keep one database lock across legacy adoption and SQLx's migration run.
    conn.lock().await?;
    migrator.set_locking(false);
    let result: Result<()> = async {
        conn.ensure_migrations_table(MIGRATIONS_TABLE).await?;
        if conn
            .list_applied_migrations(MIGRATIONS_TABLE)
            .await?
            .is_empty()
        {
            import_legacy_history(conn, &migrator).await?;
        }
        migrator.run(&mut *conn).await?;
        Ok(())
    }
    .await;
    let unlock = conn.unlock().await;
    result?;
    unlock?;
    Ok(())
}

async fn import_legacy_history(conn: &mut PgConnection, migrator: &Migrator) -> Result<()> {
    let has_legacy: bool =
        sqlx::query_scalar("SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL")
            .fetch_one(&mut *conn)
            .await?;
    if !has_legacy {
        return Ok(());
    }

    let mut tx = conn.begin().await?;
    let legacy: Vec<(Option<i64>, String)> =
        sqlx::query_as("SELECT created_at, hash FROM drizzle.__drizzle_migrations ORDER BY id")
            .fetch_all(&mut *tx)
            .await?;
    ensure!(
        legacy.len() <= LEGACY_VERSIONS.len(),
        "Unexpected Drizzle migration history"
    );
    for ((timestamp, hash), &(version, expected_timestamp)) in
        legacy.into_iter().zip(&LEGACY_VERSIONS)
    {
        let migration = migrator
            .iter()
            .find(|migration| migration.version == version)
            .context("Missing legacy SQL migration")?;
        let expected_hash = hex::encode(Sha256::digest(migration.sql.as_str().as_bytes()));
        ensure!(
            timestamp == Some(expected_timestamp) && hash == expected_hash,
            "Drizzle migration {version} does not match the original SQL"
        );
        sqlx::query(
            "INSERT INTO _sqlx_migrations (version, description, success, checksum, execution_time) VALUES ($1, $2, true, $3, 0)",
        ).bind(version).bind(migration.description.as_ref()).bind(migration.checksum.as_ref())
            .execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[sqlx::test(migrations = false)]
    async fn adopts_legacy_history_atomically_and_applies_remaining_migrations(pool: sqlx::PgPool) {
        let mut conn = pool.acquire().await.unwrap();
        let original = include_str!("../migrations/0000_init.sql");
        sqlx::raw_sql(original).execute(&mut *conn).await.unwrap();
        sqlx::raw_sql(
            "CREATE SCHEMA drizzle;
             CREATE TABLE drizzle.__drizzle_migrations (id serial PRIMARY KEY, hash text NOT NULL, created_at bigint);
             INSERT INTO rooms (id, name, room_type, access_key) VALUES ('legacy', 'Legacy', 'image', 'legacy');",
        )
        .execute(&mut *conn)
        .await
        .unwrap();
        let insert = "INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)";
        sqlx::query(insert)
            .bind(hex::encode(Sha256::digest(original.as_bytes())))
            .bind(LEGACY_VERSIONS[0].1)
            .execute(&mut *conn)
            .await
            .unwrap();
        sqlx::query(insert)
            .bind("incorrect hash")
            .bind(LEGACY_VERSIONS[1].1)
            .execute(&mut *conn)
            .await
            .unwrap();

        assert!(
            migrate(&mut conn)
                .await
                .unwrap_err()
                .to_string()
                .contains("does not match")
        );
        assert!(
            conn.list_applied_migrations(MIGRATIONS_TABLE)
                .await
                .unwrap()
                .is_empty()
        );
        sqlx::query("DELETE FROM drizzle.__drizzle_migrations WHERE id = 2")
            .execute(&mut *conn)
            .await
            .unwrap();

        migrate(&mut conn).await.unwrap();
        migrate(&mut conn).await.unwrap();
        let room: String = sqlx::query_scalar("SELECT name FROM rooms WHERE id = 'legacy'")
            .fetch_one(&mut *conn)
            .await
            .unwrap();
        assert_eq!(room, "Legacy");
        assert_eq!(
            conn.list_applied_migrations(MIGRATIONS_TABLE)
                .await
                .unwrap()
                .len(),
            sqlx::migrate!("./migrations").iter().count()
        );
    }
}
