use actix_cors::Cors;
use actix_web::{
    App, HttpResponse, HttpServer, Responder, get,
    middleware::{Logger, from_fn},
    post, web,
};
use anyhow::Result;
use config::CONFIG;
use error::AppError;
use middleware::log_internal_error;
use tokio::{fs::create_dir_all, sync::Notify};
use upload_sessions::{
    cancel_upload_session_handler, create_upload_session_handler, finalize_upload_session_handler,
    get_upload_session_handler, list_upload_sessions_handler, recover_interrupted_sessions,
    retry_upload_session_handler, start_upload_session_worker, upload_session_part_handler,
};

mod config;
mod contents;
mod database;
mod error;
mod filehash;
mod internal;
mod middleware;
mod rooms;
mod tags;
mod upload_sessions;

#[actix_web::main]
async fn main() -> std::io::Result<()> {
    env_logger::init_from_env(env_logger::Env::new().default_filter_or("info"));

    if let Some(command) = std::env::args().nth(1) {
        return database::run_command(&command)
            .await
            .map_err(std::io::Error::other);
    }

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
    let queue_ready = web::Data::new(Notify::new());
    start_upload_session_worker(db_pool.clone(), queue_ready.clone().into_inner());
    let allowed_origin = CONFIG.allowed_origin.clone();

    HttpServer::new(move || {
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
            .app_data(web::Data::new(db_pool.clone()))
            .app_data(queue_ready.clone())
            .configure(rooms::configure)
            .configure(tags::configure)
            .service(contents::list_contents)
            .service(contents::list_contents_tag_counts)
            .service(contents::get_content_detail)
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
