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
use upload_thumbnail::upload_thumbnail_handler;
use upload_video::{
    start_video_processing_worker, upload_video_chunk_handler, upload_video_start_handler,
};

use crate::upload_images::{upload_images_image_handler, upload_images_start_handler};

mod config;
mod error;
mod filehash;
mod files;
mod middleware;
mod upload_images;
mod upload_thumbnail;
mod upload_video;

#[actix_web::main]
async fn main() -> std::io::Result<()> {
    env_logger::init_from_env(env_logger::Env::new().default_filter_or("info"));

    let db_pool = sqlx::PgPool::connect(&CONFIG.database_url)
        .await
        .expect("Failed to connect DB");

    if let Some(tmp_dir) = &CONFIG.tmp_dir {
        create_dir_all(tmp_dir).await?;
    }

    let sender = start_video_processing_worker(db_pool.clone());

    HttpServer::new(move || {
        let mut temp_file_config = TempFileConfig::default();
        if let Some(tmp_dir) = &CONFIG.tmp_dir {
            temp_file_config = temp_file_config.directory(tmp_dir);
        }

        App::new()
            .wrap(Cors::permissive())
            .wrap(Logger::new("[%r] Status: %s"))
            .wrap(from_fn(log_internal_error))
            .app_data(temp_file_config)
            .app_data(web::Data::new(db_pool.clone()))
            .app_data(web::Data::new(sender.clone()))
            .service(actix_files::Files::new(
                "files",
                CONFIG.data_dir.join("contents"),
            ))
            .service(upload_thumbnail_handler)
            .service(upload_video_start_handler)
            .service(upload_video_chunk_handler)
            .service(upload_images_start_handler)
            .service(upload_images_image_handler)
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
