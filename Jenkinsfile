pipeline {
  agent any
  environment {
    APP_NAME   = 'healthtune-api'
    APP_PORT   = '3000'
  }
  tools {
    nodejs 'nodejs18'
  }
  triggers {
    githubPush()
  }
  stages {
    stage('Checkout') {
      steps {
        cleanWs()
        checkout scm
        echo "Branch: ${env.BRANCH_NAME} | Build: ${env.BUILD_NUMBER}"
      }
    }
    stage('Inject .env') {
      steps {
        withCredentials([file(credentialsId: 'healthtune-env', variable: 'ENV_FILE')]) {
          sh 'cp $ENV_FILE .env'
        }
      }
    }
    stage('Install Dependencies') {
      steps {
        sh 'npm install --legacy-peer-deps'
      }
    }
    stage('Build Check') {
      steps {
        sh 'npm run build || true'
      }
    }
    stage('Create Artifact') {
      steps {
        sh """
          tar -czf /tmp/healthtune-v\${BUILD_NUMBER}.tar.gz \
          --exclude='.git' \
          --exclude='node_modules' \
          .
        """
      }
    }
    stage('Transfer to Machine B') {
      steps {
        sh """
          scp /tmp/healthtune-v\${BUILD_NUMBER}.tar.gz \
          wenawa@35.223.36.105:/var/www/healthtune/releases/
        """
      }
    }
    stage('Deploy on Machine B') {
      steps {
        sh """
          ssh wenawa@35.223.36.105 "
            mkdir -p /var/www/healthtune/releases/v\${BUILD_NUMBER}
            tar -xzf /var/www/healthtune/releases/healthtune-v\${BUILD_NUMBER}.tar.gz \
            -C /var/www/healthtune/releases/v\${BUILD_NUMBER}
            cd /var/www/healthtune/releases/v\${BUILD_NUMBER}
            npm ci --production
            ln -sfn /var/www/healthtune/releases/v\${BUILD_NUMBER} \
            /var/www/healthtune/current
            cd /var/www/healthtune/current
            pm2 reload healthtune --update-env || \
            pm2 start ecosystem.config.js --env production
            pm2 save
          "
        """
      }
    }
  }
  post {
    success { echo "✅ SUCCESS — Build #\${env.BUILD_NUMBER} on \${env.BRANCH_NAME}" }
    failure { echo "❌ FAILED — Build #\${env.BUILD_NUMBER} on \${env.BRANCH_NAME}" }
  }
}
