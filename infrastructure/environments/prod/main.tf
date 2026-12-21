# Mainnet Production Environment — Issues #515 & #721.
# Run with:
#   terraform init -backend-config=../../backend-prod.hcl
#   terraform plan -var-file=terraform.tfvars

terraform {
  required_version = ">= 1.6.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project     = "stellar-nebula-nomad"
      Environment = "prod"
      Network     = "mainnet"
      ManagedBy   = "terraform"
    }
  }
}

variable "aws_region" {
  type        = string
  default     = "us-east-1"
  description = "Primary AWS region for Stellar Nebula Nomad mainnet production."
}

variable "vpc_id" {
  type        = string
  description = "Production VPC ID."
}

variable "subnet_ids" {
  type        = list(string)
  description = "Private subnets spanning >= 2 Availability Zones for Multi-AZ RDS and cache."
}

variable "allowed_cidr_blocks" {
  type        = list(string)
  default     = ["10.0.0.0/16"]
  description = "Production VPC CIDR blocks allowed to reach database and cache tiers."
}

variable "db_password" {
  type        = string
  sensitive   = true
  description = "Production RDS PostgreSQL master password (inject via Secrets Manager / TF_VAR_db_password)."
}

variable "cdn_aliases" {
  type        = list(string)
  default     = []
  description = "Production custom domains for CloudFront (e.g. [\"app.nebula-nomad.io\"])."
}

variable "cdn_acm_certificate_arn" {
  type        = string
  default     = ""
  description = "ACM TLS certificate ARN in us-east-1 for production CloudFront custom domain."
}

variable "cdn_waf_acl_arn" {
  type        = string
  default     = ""
  description = "Optional CLOUDFRONT-scoped AWS WAFv2 Web ACL ARN."
}

module "monitoring" {
  source        = "../../modules/monitoring"
  environment   = "prod"
  vpc_id        = var.vpc_id
  subnet_id     = var.subnet_ids[0]
  instance_type = "t3.large"
}

module "database" {
  source                       = "../../modules/database"
  environment                  = "prod"
  vpc_id                       = var.vpc_id
  subnet_ids                   = var.subnet_ids
  allowed_cidr_blocks          = var.allowed_cidr_blocks
  postgres_instance_class      = "db.t3.medium"
  allocated_storage            = 50
  max_allocated_storage        = 250
  multi_az                     = true
  backup_retention_period      = 30
  performance_insights_enabled = true
  redis_node_type              = "cache.t3.medium"
  redis_snapshot_retention_limit = 7
  db_password                  = var.db_password
}

module "secrets" {
  source      = "../../modules/secrets"
  environment = "production"
}

module "cdn" {
  source              = "../../modules/cdn"
  environment         = "production"
  price_class         = "PriceClass_All"
  aliases             = var.cdn_aliases
  acm_certificate_arn = var.cdn_acm_certificate_arn
  web_acl_id          = var.cdn_waf_acl_arn
}

output "cdn_url" {
  value       = module.cdn.distribution_url
  description = "CloudFront distribution domain for mainnet frontend assets."
}

output "postgres_endpoint" {
  value       = module.database.postgres_endpoint
  description = "Multi-AZ PostgreSQL RDS endpoint."
}

output "redis_endpoint" {
  value       = module.database.redis_endpoint
  description = "Production ElastiCache Redis endpoint."
}
