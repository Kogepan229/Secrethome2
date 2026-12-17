use actix_cors::Cors;
use actix_multipart::form::tempfile::TempFileConfig;
use actix_web::{
    App, HttpResponse, HttpServer, Responder, get,
    middleware::{Logger, from_fn},
    post, web,
};
use anyhow::Result;
use config::CONFIG;
use error::AppError;
use middleware::log_internal_error;
use tokio::fs::create_dir_all;
use upload_sessions::{
    cancel_upload_session_handler, create_upload_session_handler, finalize_upload_session_handler,
    get_upload_session_handler, list_upload_sessions_handler, recover_interrupted_sessions,
    retry_upload_session_handler, start_upload_session_worker, upload_session_part_handler,
};

mod config;
mod error;
mod filehash;
mod middleware;
mod upload_sessions;

#[actix_web::main]
async fn main() -> std::io::Result<()> {
    env_logger::init_from_env(env_logger::Env::new().default_filter_or("info"));

    let db_pool = sqlx::PgPool::connect(&CONFIG.database_url)
        .await
        .expect("Failed to connect DB");

    if let Some(tmp_dir) = &CONFIG.tmp_dir {
        create_dir_all(tmp_dir).await?;
    }
    create_dir_all(CONFIG.data_dir.join("contents")).await?;

    recover_interrupted_sessions(&db_pool)
        .await
        .expect("Failed to recover interrupted upload sessions");
    start_upload_session_worker(db_pool.clone());
    let allowed_origin = CONFIG.allowed_origin.clone();

    HttpServer::new(move || {
        let mut temp_file_config = TempFileConfig::default();
        if let Some(tmp_dir) = &CONFIG.tmp_dir {
            temp_file_config = temp_file_config.directory(tmp_dir);
        }

        let cors = match allowed_origin.as_deref() {
            Some(origin) => Cors::default()
                .allowed_origin(origin)
                .allowed_methods(vec!["GET", "POST", "PUT", "DELETE"])
                .allow_any_header(),
            None => Cors::default(),
        };

        App::new()
            .wrap(cors)
            .wrap(Logger::new("[%r] Status: %s"))
            .wrap(from_fn(log_internal_error))
            .app_data(temp_file_config)
            .app_data(web::Data::new(db_pool.clone()))
            .service(actix_files::Files::new(
                "files",
                CONFIG.data_dir.join("contents"),
            ))
            .service(create_upload_session_handler)
            .service(upload_session_part_handler)
            .service(finalize_upload_session_handler)
            .service(get_upload_session_handler)
            .service(list_upload_sessions_handler)
            .service(retry_upload_session_handler)
            .service(cancel_upload_session_handler)
            .service(health)
            .service(test)
    })
    .bind((CONFIG.host.as_str(), CONFIG.port))?
    .run()
    .await
}

#[get("/health")]
async fn health() -> impl Responder {
    HttpResponse::Ok().finish()
}

#[post("/test")]
async fn test() -> Result<impl Responder, AppError> {
    try_thing()?;
    Ok(HttpResponse::Ok())
}

fn try_thing() -> Result<(), anyhow::Error> {
    anyhow::bail!("it failed!")
}
